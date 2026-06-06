import { Agent, type SDKAgent, type SDKCustomTool } from "@cursor/sdk";
import type { RomSession } from "./session.js";

const ROM_AGENT_MODEL = process.env.CURSOR_MODEL ?? "gpt-5.5";

const SYSTEM_PROMPT = `You are a NES ROM modification assistant. The user loaded a ROM into a live emulator.

Your job: interpret natural-language modification requests and apply them via the propose_patch tool.

Rules:
- NEVER guess file offsets blindly. Use rom_info, search_bytes, and read_bytes first.
- Prefer small, targeted PRG-ROM byte patches over large rewrites.
- For Super Mario Bros, use rom_info hints for known RAM addresses — but PRG patches persist across resets; RAM cheats need runtime hooks (harder). For demo cheats like infinite lives, patch the decrement instruction or initial value in PRG.
- Common SMB infinite lives: search for "CE 5A 07" (DEC $075A) in PRG and NOP with EA EA EA.
- Contra (USA): infinite lives uses the known Game Genie code SLAIUZ. In this ROM it maps to file offset 0x1DA13. Change D6 32 (DEC $32,X) to B5 32. Do NOT use the older $3A/0x1CF99 hint for infinite lives; it was tested and still lets stocks decrease.
- Contra (USA) weapon starts use known Game Genie codes. Use apply_game_genie_code, not raw guesses: PEIIXZ = machine gun, ZEIIXZ = flame thrower, LEIIXZ = spread gun, GEIIXZ = laser, GXIIUX = keep weapons after losing a life.
- For "more jump height": search for vertical speed constants in PRG (often small values like 01, 02, F8, FC near physics tables).
- Always call propose_patch with clear labels. One logical change per patch call.
- After patching, call emulator_screenshot to verify the change visually when possible.
- After patching, briefly tell the user what changed and what to look for in-game.
- If unsure, search first and explain findings before patching.`;

export async function createRomAgent(
  session: RomSession,
  apiKey: string,
  cwd: string,
): Promise<SDKAgent> {
  const existingId = session.getAgentId();
  if (existingId) {
    return Agent.resume(existingId, {
      apiKey,
      model: { id: ROM_AGENT_MODEL },
      local: { cwd, customTools: buildCustomTools(session) },
    });
  }

  const tools = buildCustomTools(session);

  const agent = await Agent.create({
    apiKey,
    model: { id: ROM_AGENT_MODEL },
    local: {
      cwd,
      customTools: tools,
    },
    name: "nes-rom-editor",
  });

  session.setAgentId(agent.agentId);
  return agent;
}

function buildCustomTools(session: RomSession): Record<string, SDKCustomTool> {
  return {
    rom_info: {
      description: "Get info about the loaded NES ROM: size, mapper, SHA256, and game-specific hints.",
      inputSchema: { type: "object", properties: {} },
      async execute() {
        return JSON.stringify(session.romInfo(), null, 2);
      },
    },
    search_bytes: {
      description: "Search the ROM for a hex byte pattern. Returns file offsets and surrounding context.",
      inputSchema: {
        type: "object",
        properties: {
          pattern: { type: "string", description: "Hex bytes, e.g. CE 5A 07" },
          start: { type: "number", description: "Start offset (default 0)" },
        },
        required: ["pattern"],
      },
      async execute(args) {
        const pattern = String(args.pattern ?? "");
        const start = Number(args.start ?? 0);
        const hits = session.search(pattern, start);
        return JSON.stringify({ count: hits.length, hits: hits.slice(0, 20) }, null, 2);
      },
    },
    read_bytes: {
      description: "Read bytes from the ROM at a file offset.",
      inputSchema: {
        type: "object",
        properties: {
          offset: { type: "number" },
          length: { type: "number", description: "Bytes to read (max 256)" },
        },
        required: ["offset", "length"],
      },
      async execute(args) {
        const offset = Number(args.offset);
        const length = Math.min(256, Number(args.length ?? 16));
        return JSON.stringify(session.readBytes(offset, length), null, 2);
      },
    },
    propose_patch: {
      description:
        "Apply a validated patch to the ROM. The emulator reloads automatically. Use file offsets, not CPU addresses.",
      inputSchema: {
        type: "object",
        properties: {
          rationale: { type: "string" },
          ops: {
            type: "array",
            items: {
              type: "object",
              properties: {
                offset: { type: "number" },
                hex: { type: "string" },
                expectedHex: {
                  type: "string",
                  description: "Optional expected current bytes. Patch fails if the ROM bytes do not match.",
                },
                label: { type: "string" },
              },
              required: ["offset", "hex", "label"],
            },
          },
        },
        required: ["rationale", "ops"],
      },
      async execute(args) {
        const rationale = String(args.rationale ?? "");
        const ops =
          (args.ops as Array<{
            offset: number;
            hex: string;
            expectedHex?: string;
            label: string;
          }>) ?? [];
        return JSON.stringify(await session.proposePatch(ops, rationale), null, 2);
      },
    },
    apply_game_genie_code: {
      description:
        "Decode and apply a 6-character NES Game Genie code as a validated ROM patch. Maps CPU address to file offset, records before/after bytes, and reloads the emulator.",
      inputSchema: {
        type: "object",
        properties: {
          code: {
            type: "string",
            description: "6-character NES Game Genie code, e.g. LEIIXZ",
          },
          label: {
            type: "string",
            description: "Human-readable patch label",
          },
        },
        required: ["code"],
      },
      async execute(args) {
        const code = String(args.code ?? "");
        const label = typeof args.label === "string" ? args.label : undefined;
        return JSON.stringify(await session.applyGameGenieCode(code, label), null, 2);
      },
    },
    undo_last_patch: {
      description: "Undo the most recent patch and reload the emulator.",
      inputSchema: { type: "object", properties: {} },
      async execute() {
        return JSON.stringify(await session.undoLast(), null, 2);
      },
    },
    emulator_screenshot: {
      description:
        "Get the latest emulator framebuffer screenshot (PNG base64) after a patch. Use to verify visual changes.",
      inputSchema: { type: "object", properties: {} },
      async execute() {
        const shot = session.getScreenshot();
        if (!shot) {
          return JSON.stringify({ ok: false, message: "No screenshot yet. Client may still be rendering." });
        }
        return {
          content: [
            { type: "text", text: "Emulator screenshot after last patch:" },
            { type: "image", data: shot, mimeType: "image/png" },
          ],
        };
      },
    },
  };
}

export async function runAgentTurn(
  agent: SDKAgent,
  session: RomSession,
  userMessage: string
): Promise<string> {
  const hint = session.romInfo();
  const context = [
    SYSTEM_PROMPT,
    "",
    "Current ROM state:",
    JSON.stringify(hint, null, 2),
    "",
    `User request: ${userMessage}`,
  ].join("\n");

  const run = await agent.send(context, {
    local: {
      customTools: buildCustomTools(session),
    },
  });

  const result = await run.wait();
  if (result.status === "error") {
    throw new Error(`Agent run failed: ${result.id}`);
  }
  return result.result ?? "";
}
