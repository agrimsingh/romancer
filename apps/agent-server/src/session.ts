import {
  applyPatchSet,
  type PatchOp,
  type PatchSet,
  describePatch,
} from "@romancer/patch-engine";
import {
  bytesToHex,
  cpuToFileOffset,
  hexToBytes,
  layoutFromRom,
  searchBytes,
  sha256,
  type RomLayout,
} from "@romancer/rom-core";
import { formatHints, matchGameHints } from "./game-hints.js";

export type SessionState = {
  originalRom: Uint8Array;
  workingRom: Uint8Array;
  originalSha256: string;
  workingSha256: string;
  layout: RomLayout;
  patchStack: PatchSet[];
  agentId: string | null;
  gameHint: ReturnType<typeof matchGameHints>;
  lastScreenshotPng: string | null;
};

export class RomSession {
  #state: SessionState | null = null;
  #onRomUpdated: (rom: Uint8Array, patch?: PatchSet) => void;

  constructor(onRomUpdated: (rom: Uint8Array, patch?: PatchSet) => void) {
    this.#onRomUpdated = onRomUpdated;
  }

  get state(): SessionState | null {
    return this.#state;
  }

  async loadRom(data: Uint8Array): Promise<SessionState> {
    const hash = await sha256(data);
    const layout = layoutFromRom(data, hash);
    const title = extractInternalTitle(data, layout);

    this.#state = {
      originalRom: new Uint8Array(data),
      workingRom: new Uint8Array(data),
      originalSha256: hash,
      workingSha256: hash,
      layout,
      patchStack: [],
      agentId: null,
      gameHint: matchGameHints(title),
      lastScreenshotPng: null,
    };

    return this.#state;
  }

  setAgentId(id: string) {
    if (!this.#state) throw new Error("No ROM loaded");
    this.#state.agentId = id;
  }

  getAgentId(): string | null {
    return this.#state?.agentId ?? null;
  }

  requireState(): SessionState {
    if (!this.#state) throw new Error("Load a ROM first");
    return this.#state;
  }

  romInfo() {
    const s = this.requireState();
    const h = s.layout.header;
    return {
      sha256: s.workingSha256,
      originalSha256: s.originalSha256,
      size: s.workingRom.length,
      prgSize: s.layout.prgSize,
      chrSize: s.layout.chrSize,
      mapper: h.mapper,
      mirroring: h.mirroring,
      patchCount: s.patchStack.length,
      game: s.gameHint?.title ?? "unknown",
      hints: s.gameHint ? formatHints(s.gameHint) : null,
    };
  }

  search(patternHex: string, start = 0) {
    const s = this.requireState();
    const pattern = hexToBytes(patternHex);
    const hits = searchBytes(s.workingRom, pattern, start);
    return hits.map((offset) => ({
      offset,
      hex: `0x${offset.toString(16).toUpperCase()}`,
      context: bytesToHex(
        s.workingRom.slice(Math.max(0, offset - 4), offset + pattern.length + 4),
      ),
    }));
  }

  readBytes(offset: number, length: number) {
    const s = this.requireState();
    if (offset < 0 || length < 1 || offset + length > s.workingRom.length) {
      throw new Error(`read out of range: offset=${offset} length=${length}`);
    }
    const slice = s.workingRom.slice(offset, offset + length);
    return {
      offset,
      length,
      hex: bytesToHex(slice),
      bytes: Array.from(slice),
    };
  }

  async proposePatch(
    ops: Array<{ offset: number; hex: string; expectedHex?: string; label: string }>,
    rationale: string,
  ) {
    const s = this.requireState();
    const beforeOps = ops.map((op) => {
      const bytes = hexToBytes(op.hex);
      const current = s.workingRom.slice(op.offset, op.offset + bytes.length);
      const expected = op.expectedHex ? hexToBytes(op.expectedHex) : null;

      if (expected) {
        const actualHex = bytesToHex(current);
        const expectedHex = bytesToHex(expected);
        if (actualHex !== expectedHex) {
          throw new Error(
            `${op.label}: expected ${expectedHex} at 0x${op.offset.toString(16).toUpperCase()}, got ${actualHex}`,
          );
        }
      }

      return {
        offset: op.offset,
        label: op.label,
        before: bytesToHex(current),
        after: bytesToHex(bytes),
      };
    });
    const patchOps: PatchOp[] = ops.map((op) => ({
      kind: "write",
      offset: op.offset,
      bytes: hexToBytes(op.hex),
      label: op.label,
    }));

    const before = bytesToHex(s.workingRom.slice(0, Math.min(32, s.workingRom.length)));
    const result = applyPatchSet(
      s.workingRom,
      s.workingSha256,
      patchOps,
      rationale,
    );
    result.sha256 = await sha256(result.rom);

    s.workingRom = result.rom;
    s.workingSha256 = result.sha256;
    s.patchStack.push(result.patch);

    this.#onRomUpdated(s.workingRom, result.patch);

    return {
      ok: true,
      patchId: result.patch.id,
      newSha256: result.sha256,
      summary: describePatch(result.patch),
      beforePreview: before,
      afterPreview: bytesToHex(result.rom.slice(0, Math.min(32, result.rom.length))),
      ops: beforeOps,
    };
  }

  async applyGameGenieCode(code: string, label?: string) {
    const s = this.requireState();
    const decoded = decodeGameGenieCode(code);
    const offset = cpuToFileOffset(s.layout, decoded.address);

    if (offset === null) {
      throw new Error(
        `${decoded.code}: CPU address $${decoded.address.toString(16).toUpperCase()} could not be mapped to a ROM file offset`,
      );
    }

    const current = s.workingRom[offset];
    if (current === decoded.data) {
      return {
        ok: true,
        alreadyApplied: true,
        code: decoded.code,
        cpuAddress: `0x${decoded.address.toString(16).toUpperCase()}`,
        offset,
        before: bytesToHex(new Uint8Array([current])),
        after: bytesToHex(new Uint8Array([decoded.data])),
      };
    }

    return this.proposePatch(
      [
        {
          offset,
          hex: bytesToHex(new Uint8Array([decoded.data])),
          expectedHex: bytesToHex(new Uint8Array([current])),
          label: label ?? `game_genie_${decoded.code.toLowerCase()}`,
        },
      ],
      `Apply NES Game Genie code ${decoded.code}`,
    );
  }

  async undoLast() {
    const s = this.requireState();
    const last = s.patchStack.pop();
    if (!last) throw new Error("No patches to undo");

    s.workingRom = rebuildRom(s.originalRom, s.patchStack);
    s.workingSha256 = await sha256(s.workingRom);
    this.#onRomUpdated(s.workingRom);
    return { ok: true, undone: last.id };
  }

  getWorkingRom(): Uint8Array {
    return new Uint8Array(this.requireState().workingRom);
  }

  setScreenshot(pngBase64: string) {
    this.requireState().lastScreenshotPng = pngBase64;
  }

  getScreenshot(): string | null {
    return this.requireState().lastScreenshotPng;
  }
}

const GAME_GENIE_ALPHABET = "APZLGITYEOXUKSVN";

function decodeGameGenieCode(code: string): { code: string; address: number; data: number } {
  const cleaned = code.toUpperCase().replace(/[^A-Z]/g, "");
  if (cleaned.length !== 6) {
    throw new Error(`Only 6-character NES Game Genie codes are supported right now: ${code}`);
  }

  const n = Array.from(cleaned, (char) => {
    const value = GAME_GENIE_ALPHABET.indexOf(char);
    if (value === -1) throw new Error(`Invalid Game Genie character: ${char}`);
    return value;
  });

  const address =
    0x8000 +
    (((n[3] & 7) << 12) |
      ((n[5] & 7) << 8) |
      ((n[4] & 8) << 8) |
      ((n[2] & 7) << 4) |
      ((n[1] & 8) << 4) |
      (n[4] & 7) |
      (n[3] & 8));

  const data = ((n[1] & 7) << 4) | ((n[0] & 8) << 4) | (n[0] & 7) | (n[5] & 8);

  return { code: cleaned, address, data };
}

function rebuildRom(original: Uint8Array, patches: PatchSet[]): Uint8Array {
  const rom = new Uint8Array(original);
  for (const patch of patches) {
    for (const op of patch.ops) {
      rom.set(op.bytes, op.offset);
    }
  }
  return rom;
}

const TITLE_STRINGS: Array<{ needle: string; title: string }> = [
  { needle: "SUPER MARIO", title: "SUPER MARIO BROS." },
  { needle: "CONTRA", title: "CONTRA" },
  { needle: "KONAMI", title: "KONAMI" },
];

function extractInternalTitle(data: Uint8Array, layout: RomLayout): string | undefined {
  const prg = data.slice(layout.prgOffset, layout.prgOffset + layout.prgSize);
  for (const { needle, title } of TITLE_STRINGS) {
    if (searchBytes(prg, new TextEncoder().encode(needle)).length > 0) {
      return needle === "KONAMI" ? "KONAMI GAME" : title;
    }
  }
  return undefined;
}
