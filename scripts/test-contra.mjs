#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import WebSocket from "ws";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const romPath = resolve(root, "roms/Contra (USA).nes");
const rom = readFileSync(romPath);
const b64 = rom.toString("base64");

const ws = new WebSocket(process.env.AGENT_WS ?? "ws://localhost:8787");

ws.on("open", () => {
  ws.send(JSON.stringify({ type: "load_rom", data: b64 }));
});

ws.on("message", (raw) => {
  const msg = JSON.parse(String(raw));
  if (msg.type === "rom_loaded") {
    console.log("loaded:", msg.game, msg.sha256.slice(0, 16) + "…", msg.size, "bytes");
    if (msg.game !== "Contra (USA)") {
      console.error("expected Contra (USA), got", msg.game);
      process.exit(1);
    }
    console.log("ok");
    ws.close();
    process.exit(0);
  }
  if (msg.type === "error") {
    console.error(msg.message);
    process.exit(1);
  }
});

ws.on("error", (err) => {
  console.error("ws error:", err.message);
  console.error("is agent server running? npm run dev:agent");
  process.exit(1);
});

setTimeout(() => {
  console.error("timeout");
  process.exit(1);
}, 5000);
