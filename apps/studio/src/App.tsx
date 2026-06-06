import { useCallback, useEffect, useRef, useState } from "react";
import { useAgentSocket } from "./useAgentSocket";
import { useNes } from "./useNes";

const DEV_ROM = "/roms/Contra%20(USA).nes";

export function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const emulatorWrapRef = useRef<HTMLDivElement>(null);
  const [input, setInput] = useState("");
  const [loadError, setLoadError] = useState<string | null>(null);
  const [emulatorReady, setEmulatorReady] = useState(false);
  const localRomRef = useRef<Uint8Array | null>(null);

  const { loadRom: loadIntoEmulator, reset } = useNes(canvasRef);
  const sendScreenshotRef = useRef<(data: string) => void>(() => {});

  const captureScreenshot = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const data = canvas.toDataURL("image/png").replace(/^data:image\/png;base64,/, "");
    sendScreenshotRef.current(data);
  }, []);

  const onRomUpdated = useCallback(
    (rom: Uint8Array) => {
      localRomRef.current = rom;
      loadIntoEmulator(rom);
      setTimeout(captureScreenshot, 1200);
    },
    [loadIntoEmulator, captureScreenshot],
  );

  const { connected, messages, busy, romInfo, suggestions, loadRom, sendChat, undo, sendScreenshot } =
    useAgentSocket(onRomUpdated);

  useEffect(() => {
    sendScreenshotRef.current = sendScreenshot;
  }, [sendScreenshot]);

  useEffect(() => {
    if (connected && localRomRef.current) {
      loadRom(localRomRef.current);
    }
  }, [connected, loadRom]);

  const loadRomBytes = async (buf: Uint8Array) => {
    setLoadError(null);
    try {
      localRomRef.current = buf;
      loadIntoEmulator(buf);
      setEmulatorReady(true);
      emulatorWrapRef.current?.focus();
      if (buf.length >= 16 && buf[5] === 0) {
        setLoadError(
          "Warning: ROM header reports 0 CHR — graphics may be missing. Try a full .nes dump.",
        );
      }
      if (connected) {
        loadRom(buf);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setLoadError(message);
      throw err;
    }
  };

  const onFile = async (file: File) => {
    try {
      await loadRomBytes(new Uint8Array(await file.arrayBuffer()));
    } catch {
      /* loadError set */
    }
  };

  const onLoadDevRom = async () => {
    try {
      const res = await fetch(DEV_ROM);
      if (!res.ok) throw new Error(`Failed to fetch ${DEV_ROM} (${res.status})`);
      await loadRomBytes(new Uint8Array(await res.arrayBuffer()));
    } catch {
      /* loadError set */
    }
  };

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    sendChat(input);
    setInput("");
  };

  return (
    <div className="app">
      <section className="panel">
        <div className="header">
          <div>
            <div className="title">Romancer</div>
            <div className="status">
              {connected ? "agent connected" : "connecting to agent…"}
              {romInfo ? ` · ${romInfo.game}` : emulatorReady ? " · rom in emulator" : ""}
            </div>
            {loadError ? <div className="status" style={{ color: "#e88" }}>{loadError}</div> : null}
          </div>
          <div className="controls">
            <button type="button" onClick={() => void onLoadDevRom()}>
              Load test ROM
            </button>
            <label className="file-btn">
              Load ROM
              <input
                type="file"
                accept=".nes"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void onFile(f);
                }}
              />
            </label>
            <button type="button" onClick={reset} disabled={!emulatorReady}>
              Reset
            </button>
            <button type="button" onClick={undo} disabled={!romInfo || !connected}>
              Undo patch
            </button>
          </div>
        </div>

        <div
          ref={emulatorWrapRef}
          className="emulator-wrap"
          tabIndex={0}
          onPointerDown={(e) => {
            e.currentTarget.focus();
          }}
        >
          <canvas id="nes" ref={canvasRef} />
          <p className="hint">
            Click game, then: arrows = D-pad · Z/A = A · X/S = B · Enter/Space = Start · Tab/Shift =
            Select
          </p>
        </div>
      </section>

      <section className="panel panel--chat">
        <div className="title">Modify</div>

        <div className="messages">
          {messages.length === 0 && (
            <div className="msg msg--system">
              Load a ROM. Game-specific edit suggestions appear after identification.
            </div>
          )}
          {messages.map((m, i) => (
            <div key={i} className={`msg msg--${m.role}`}>
              {m.text}
            </div>
          ))}
        </div>

        {romInfo ? (
          <div className="controls" style={{ marginBottom: "0.5rem" }}>
            {suggestions.map((s) => (
              <button
                key={s}
                type="button"
                disabled={busy || !romInfo || !connected}
                onClick={() => sendChat(s)}
              >
                {s}
              </button>
            ))}
          </div>
        ) : null}

        <form className="chat-form" onSubmit={onSubmit}>
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={romInfo ? "Describe a modification…" : "Load a ROM first"}
            disabled={!romInfo || !connected || busy}
          />
          <button type="submit" disabled={!romInfo || !connected || busy || !input.trim()}>
            {busy ? "…" : "Send"}
          </button>
        </form>
      </section>
    </div>
  );
}
