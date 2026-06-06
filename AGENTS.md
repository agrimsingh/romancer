## Learned User Preferences
- User wants terse, expert-level answers with concrete technical detail, not generic high-level framing.
- For this project, call out clearly when a ROM patch is hardcoded game knowledge versus a generic on-the-fly analysis flow.
- User expects patch claims to include concrete verification signals, such as applied offsets, before/after bytes, and whether the emulator reloaded.
## Learned Workspace Facts
- This repo is a NES/GBA ROM-editing demo where a Cursor SDK local agent turns natural-language requests into validated ROM patch operations shown in a live emulator.
- The app has a React/Vite studio at `http://localhost:5173` and a WebSocket agent server at `ws://localhost:8787`.
- ROM patches currently live only in the agent server's in-memory `workingRom` and `patchStack`; they are not saved to disk and do not mutate files under `roms/`.
- The ROM-editing SDK model defaults to `gpt-5.5`, with `CURSOR_MODEL` as the environment override.
- `jsnes` expects ROM bytes as a binary string, not a raw `Uint8Array`, when loading ROM data.
- Generic "any game" support is not solved by hardcoded hints; the planned path is RAM snapshots/diffs, PRG disassembly, write tracing, compare-byte patching, and replay verification.
- The old Contra `$3A` / `0x1CF99` infinite-lives hint was disproven; the corrected known patch is Game Genie `SLAIUZ`, mapping to `0x1DA13` as `D6 32` -> `B5 32`.
- The checked-in Contra test ROM reports 0 CHR banks, so emulator graphics may be missing even when PRG patches apply.
