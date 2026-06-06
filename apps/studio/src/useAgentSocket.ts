import { useCallback, useEffect, useRef, useState } from "react";

const WS_URL = import.meta.env.VITE_AGENT_WS ?? "ws://localhost:8787";

export type ChatMessage =
  | { role: "user"; text: string }
  | { role: "agent"; text: string }
  | { role: "system"; text: string };

type ServerMessage =
  | { type: "ready" }
  | { type: "rom_loaded"; sha256: string; size: number; game: string; suggestions?: string[] }
  | { type: "rom_updated"; data: string }
  | { type: "chat_delta"; text: string }
  | { type: "chat_done"; text: string }
  | { type: "error"; message: string }
  | { type: "status"; message: string };

function fromBase64(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function toBase64(data: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < data.length; i++) bin += String.fromCharCode(data[i]);
  return btoa(bin);
}

export function useAgentSocket(onRomUpdated: (rom: Uint8Array) => void) {
  const wsRef = useRef<WebSocket | null>(null);
  const [connected, setConnected] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [busy, setBusy] = useState(false);
  const [romInfo, setRomInfo] = useState<{ sha256: string; game: string } | null>(null);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const agentBufferRef = useRef("");

  useEffect(() => {
    const ws = new WebSocket(WS_URL);
    wsRef.current = ws;

    ws.onopen = () => setConnected(true);
    ws.onclose = () => setConnected(false);

    ws.onmessage = (ev) => {
      const msg = JSON.parse(String(ev.data)) as ServerMessage;

      switch (msg.type) {
        case "rom_loaded":
          setRomInfo({ sha256: msg.sha256.slice(0, 12), game: msg.game });
          setSuggestions(msg.suggestions ?? fallbackSuggestions(msg.game));
          setMessages((m) => [
            ...m,
            { role: "system", text: `Loaded ${msg.game} (${msg.size} bytes)` },
          ]);
          break;
        case "rom_updated":
          onRomUpdated(fromBase64(msg.data));
          setMessages((m) => [
            ...m,
            { role: "system", text: "ROM patched — emulator reloaded" },
          ]);
          break;
        case "chat_delta":
          agentBufferRef.current += msg.text;
          setMessages((m) => {
            const last = m[m.length - 1];
            if (last?.role === "agent") {
              return [...m.slice(0, -1), { role: "agent", text: agentBufferRef.current }];
            }
            return [...m, { role: "agent", text: agentBufferRef.current }];
          });
          break;
        case "chat_done":
          setBusy(false);
          setMessages((m) => {
            const finalText = msg.text || agentBufferRef.current;
            if (!finalText) return m;
            const last = m[m.length - 1];
            if (last?.role === "agent") {
              return [...m.slice(0, -1), { role: "agent", text: finalText }];
            }
            return [...m, { role: "agent", text: finalText }];
          });
          agentBufferRef.current = "";
          break;
        case "status":
          setMessages((m) => [...m, { role: "system", text: msg.message }]);
          break;
        case "error":
          setBusy(false);
          setMessages((m) => [...m, { role: "system", text: `Error: ${msg.message}` }]);
          break;
      }
    };

    return () => ws.close();
  }, [onRomUpdated]);

  const sendScreenshot = useCallback((pngBase64: string) => {
    wsRef.current?.send(JSON.stringify({ type: "screenshot", data: pngBase64 }));
  }, []);

  const loadRom = useCallback((data: Uint8Array) => {
    wsRef.current?.send(JSON.stringify({ type: "load_rom", data: toBase64(data) }));
  }, []);

  const sendChat = useCallback((text: string) => {
    if (!text.trim() || busy) return;
    setMessages((m) => [...m, { role: "user", text }]);
    agentBufferRef.current = "";
    setBusy(true);
    wsRef.current?.send(JSON.stringify({ type: "chat", text }));
  }, [busy]);

  const undo = useCallback(() => {
    wsRef.current?.send(JSON.stringify({ type: "undo" }));
  }, []);

  return { connected, messages, busy, romInfo, suggestions, loadRom, sendChat, undo, sendScreenshot };
}

function fallbackSuggestions(game: string): string[] {
  if (game.toLowerCase().includes("contra")) {
    return [
      "give me infinite lives",
      "start me with machine gun",
      "start me with flame thrower",
      "give me the spread gun",
      "start me with laser",
      "keep weapons after death",
    ];
  }

  return ["show ROM info", "find likely lives counter", "find likely timer counter"];
}
