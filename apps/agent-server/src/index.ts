import { config } from "dotenv";
import { createServer } from "node:http";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { PatchSet } from "@romancer/patch-engine";
import { WebSocketServer, type WebSocket } from "ws";
import { createRomAgent, runAgentTurn } from "./agent.js";
import { RomSession } from "./session.js";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
config({ path: resolve(REPO_ROOT, ".env") });

const PORT = Number(process.env.PORT ?? 8787);
const CWD = REPO_ROOT;

type ClientMessage =
  | { type: "load_rom"; data: string }
  | { type: "chat"; text: string }
  | { type: "undo" }
  | { type: "screenshot"; data: string };

type ServerMessage =
  | { type: "ready" }
  | { type: "rom_loaded"; sha256: string; size: number; game: string; suggestions: string[] }
  | { type: "rom_updated"; data: string }
  | { type: "chat_delta"; text: string }
  | { type: "chat_done"; text: string }
  | { type: "error"; message: string }
  | { type: "status"; message: string };

function send(ws: WebSocket, msg: ServerMessage) {
  if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg));
}

function broadcast(clients: Set<WebSocket>, msg: ServerMessage) {
  for (const ws of clients) send(ws, msg);
}

function toBase64(data: Uint8Array): string {
  return Buffer.from(data).toString("base64");
}

function fromBase64(data: string): Uint8Array {
  return new Uint8Array(Buffer.from(data, "base64"));
}

const clients = new Set<WebSocket>();
let agent: Awaited<ReturnType<typeof createRomAgent>> | null = null;
let busy = false;

const session = new RomSession((rom, patch) => {
  broadcast(clients, { type: "rom_updated", data: toBase64(rom) });
  if (patch) {
    broadcast(clients, { type: "status", message: formatPatchStatus(patch) });
  }
});

function formatPatchStatus(patch: PatchSet): string {
  const ops = patch.ops
    .map(
      (op) =>
        `${op.label}: ${op.bytes.length} byte(s) at 0x${op.offset.toString(16).toUpperCase()}`,
    )
    .join("; ");
  return `Applied patch ${patch.id}: ${patch.rationale}. ${ops}`;
}

function suggestionsForGame(gameId?: string): string[] {
  if (gameId === "contra") {
    return [
      "give me infinite lives",
      "start me with machine gun",
      "start me with flame thrower",
      "give me the spread gun",
      "start me with laser",
      "keep weapons after death",
    ];
  }

  return [
    "find likely lives counter",
    "find likely timer counter",
    "search for invincibility logic",
    "show ROM info",
  ];
}

const server = createServer((_req, res) => {
  res.writeHead(200, { "Content-Type": "text/plain" });
  res.end("romancer agent server");
});

const wss = new WebSocketServer({ server });

wss.on("connection", (ws) => {
  clients.add(ws);
  send(ws, { type: "ready" });

  const state = session.state;
  if (state) {
    send(ws, {
      type: "rom_loaded",
      sha256: state.workingSha256,
      size: state.workingRom.length,
      game: state.gameHint?.title ?? "unknown",
      suggestions: suggestionsForGame(state.gameHint?.id),
    });
  }

  ws.on("close", () => clients.delete(ws));

  ws.on("message", async (raw) => {
    let msg: ClientMessage;
    try {
      msg = JSON.parse(String(raw)) as ClientMessage;
    } catch {
      send(ws, { type: "error", message: "Invalid JSON" });
      return;
    }

    try {
      if (msg.type === "load_rom") {
        const data = fromBase64(msg.data);
        const loaded = await session.loadRom(data);
        agent = null;
        broadcast(clients, {
          type: "rom_loaded",
          sha256: loaded.workingSha256,
          size: loaded.workingRom.length,
          game: loaded.gameHint?.title ?? "unknown",
          suggestions: suggestionsForGame(loaded.gameHint?.id),
        });
        return;
      }

      if (msg.type === "undo") {
        await session.undoLast();
        send(ws, { type: "status", message: "Undid last patch" });
        return;
      }

      if (msg.type === "screenshot") {
        session.setScreenshot(msg.data);
        return;
      }

      if (msg.type === "chat") {
        if (!session.state) {
          send(ws, { type: "error", message: "Load a ROM first" });
          return;
        }
        if (busy) {
          send(ws, { type: "error", message: "Agent is busy" });
          return;
        }

        const apiKey = process.env.CURSOR_API_KEY;
        if (!apiKey) {
          send(ws, { type: "error", message: "CURSOR_API_KEY not set in .env" });
          return;
        }

        busy = true;
        broadcast(clients, { type: "status", message: "Agent thinking..." });

        try {
          if (!agent) {
            agent = await createRomAgent(session, apiKey, CWD);
          }

          const text = await runAgentTurn(agent, session, msg.text);

          broadcast(clients, { type: "chat_done", text });
        } finally {
          busy = false;
        }
      }
    } catch (err) {
      busy = false;
      const message = err instanceof Error ? err.message : String(err);
      send(ws, { type: "error", message });
    }
  });
});

server.listen(PORT, () => {
  console.log(`agent server ws://localhost:${PORT}`);
});

process.on("SIGINT", async () => {
  await agent?.[Symbol.asyncDispose]?.();
  process.exit(0);
});
