export type NesPlatform = "nes";

export type InesHeader = {
  prgRomSize: number;
  chrRomSize: number;
  mapper: number;
  mirroring: "horizontal" | "vertical";
  hasTrainer: boolean;
  hasBattery: boolean;
};

export type RomLayout = {
  platform: NesPlatform;
  sha256: string;
  headerSize: number;
  prgOffset: number;
  prgSize: number;
  chrOffset: number;
  chrSize: number;
  header: InesHeader;
};

export function parseInesHeader(data: Uint8Array): InesHeader {
  if (data.length < 16) throw new Error("ROM too small for iNES header");
  if (data[0] !== 0x4e || data[1] !== 0x45 || data[2] !== 0x53 || data[3] !== 0x1a) {
    throw new Error("Not a valid iNES ROM (missing NES\\x1A magic)");
  }

  const flags6 = data[6];
  const flags7 = data[7];
  const prgBanks = data[4];
  const chrBanks = data[5];

  return {
    prgRomSize: prgBanks * 16 * 1024,
    chrRomSize: chrBanks * 8 * 1024,
    mapper: (flags7 & 0xf0) | (flags6 >> 4),
    mirroring: flags6 & 1 ? "vertical" : "horizontal",
    hasTrainer: Boolean(flags6 & 4),
    hasBattery: Boolean(flags6 & 2),
  };
}

export function layoutFromRom(data: Uint8Array, sha256: string): RomLayout {
  const header = parseInesHeader(data);
  let offset = 16;
  if (header.hasTrainer) offset += 512;

  const prgOffset = offset;
  const prgSize = header.prgRomSize;
  const chrOffset = prgOffset + prgSize;
  const chrSize = header.chrRomSize;

  if (data.length < chrOffset + chrSize) {
    throw new Error(
      `ROM truncated: expected ${chrOffset + chrSize} bytes, got ${data.length}`,
    );
  }

  return {
    platform: "nes",
    sha256,
    headerSize: header.hasTrainer ? 16 + 512 : 16,
    prgOffset,
    prgSize,
    chrOffset,
    chrSize,
    header,
  };
}

export function cpuToFileOffset(layout: RomLayout, cpuAddr: number): number | null {
  if (cpuAddr < 0x8000 || cpuAddr > 0xffff) return null;

  if (layout.prgSize <= 16 * 1024) {
    return layout.prgOffset + ((cpuAddr - 0x8000) % (16 * 1024));
  }

  if (cpuAddr < 0xc000) {
    return layout.prgOffset + (cpuAddr - 0x8000);
  }

  const secondBankOffset = layout.prgSize - 16 * 1024;
  return layout.prgOffset + secondBankOffset + (cpuAddr - 0xc000);
}

export function searchBytes(data: Uint8Array, pattern: Uint8Array, start = 0): number[] {
  if (pattern.length === 0) return [];
  const hits: number[] = [];

  for (let i = Math.max(0, start); i <= data.length - pattern.length; i++) {
    let match = true;
    for (let j = 0; j < pattern.length; j++) {
      if (data[i + j] !== pattern[j]) {
        match = false;
        break;
      }
    }
    if (match) hits.push(i);
  }

  return hits;
}

export function hexToBytes(hex: string): Uint8Array {
  const cleaned = hex.replace(/\s+/g, "").replace(/^0x/i, "");
  if (cleaned.length % 2 !== 0) throw new Error("Hex string must have even length");
  const out = new Uint8Array(cleaned.length / 2);
  for (let i = 0; i < out.length; i++) {
    const byte = cleaned.slice(i * 2, i * 2 + 2);
    const value = Number.parseInt(byte, 16);
    if (Number.isNaN(value)) throw new Error(`Invalid hex byte: ${byte}`);
    out[i] = value;
  }
  return out;
}

export function bytesToHex(bytes: Uint8Array, sep = " "): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join(sep);
}

export async function sha256(data: Uint8Array): Promise<string> {
  const copy = new Uint8Array(data);
  const hash = await crypto.subtle.digest("SHA-256", copy);
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, "0")).join("");
}
