# Romancer

Natural-language NES ROM editing with live emulator preview. Describe a change in chat; a Cursor agent searches the ROM, proposes byte patches, and the game reloads.

## Prerequisites

- Node 20+
- [Cursor API key](https://cursor.com/dashboard/api) in `.env`

## Setup

```bash
cp .env.example .env
# edit .env and set CURSOR_API_KEY

npm install
npm run build -w @romancer/rom-core
npm run build -w @romancer/patch-engine
```

## Run

Terminal 1 — agent server:

```bash
npm run dev:agent
```

Terminal 2 — UI:

```bash
npm run dev:ui
```

Open http://localhost:5173, load your `.nes` ROM, type a modification.

## How it works

1. You load a ROM (stays local, never uploaded to Cursor cloud).
2. Chat goes to a **local** Cursor SDK agent with custom tools: `search_bytes`, `read_bytes`, `propose_patch`.
3. Patches apply to a working copy; the emulator hot-reloads.
4. Undo rolls back the last patch.

Super Mario Bros has built-in address hints. Other games work via byte search but may need more agent turns.

## Controls

- D-pad: arrow keys
- A / B: A / S
- Start: Enter
- Select: Shift

## Legal

Only use ROMs you own. This tool exports patches in-session only; it does not distribute copyrighted ROMs.
