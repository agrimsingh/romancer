export type WriteOp = {
  kind: "write";
  offset: number;
  bytes: Uint8Array;
  label: string;
};

export type PatchOp = WriteOp;

export type PatchSet = {
  id: string;
  parentSha256: string;
  ops: PatchOp[];
  rationale: string;
  createdAt: number;
};

export type PatchResult = {
  rom: Uint8Array;
  sha256: string;
  patch: PatchSet;
};

export function validatePatchOp(rom: Uint8Array, op: PatchOp): string | null {
  if (op.offset < 0) return "offset must be non-negative";
  if (op.bytes.length === 0) return "bytes must not be empty";
  if (op.offset + op.bytes.length > rom.length) {
    return `write ${op.bytes.length} bytes at 0x${op.offset.toString(16)} exceeds ROM size ${rom.length}`;
  }
  return null;
}

export function applyPatchSet(
  rom: Uint8Array,
  parentSha256: string,
  ops: PatchOp[],
  rationale: string,
  id = crypto.randomUUID(),
): PatchResult {
  for (const op of ops) {
    const err = validatePatchOp(rom, op);
    if (err) throw new Error(`${op.label}: ${err}`);
  }

  const next = new Uint8Array(rom);
  for (const op of ops) {
    next.set(op.bytes, op.offset);
  }

  const patch: PatchSet = {
    id,
    parentSha256,
    ops: ops.map((op) => ({
      ...op,
      bytes: new Uint8Array(op.bytes),
    })),
    rationale,
    createdAt: Date.now(),
  };

  return { rom: next, sha256: "", patch };
}

export function undoPatch(rom: Uint8Array, patch: PatchSet, originalRom: Uint8Array): Uint8Array {
  const next = new Uint8Array(rom);
  for (const op of patch.ops) {
    for (let i = 0; i < op.bytes.length; i++) {
      next[op.offset + i] = originalRom[op.offset + i];
    }
  }
  return next;
}

export function describePatch(patch: PatchSet): string {
  const lines = patch.ops.map(
    (op) =>
      `- ${op.label}: write ${op.bytes.length} byte(s) at 0x${op.offset.toString(16).toUpperCase()}`,
  );
  return [`Patch ${patch.id}: ${patch.rationale}`, ...lines].join("\n");
}
