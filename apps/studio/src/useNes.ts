import { NES } from "jsnes";
import { useCallback, useEffect, useRef } from "react";
import { uint8ToBinaryString } from "./romBinary";

// jsnes: A=0 B=1 SELECT=2 START=3 UP=4 DOWN=5 LEFT=6 RIGHT=7
const KEY_MAP: Record<string, number> = {
  ArrowUp: 4,
  ArrowDown: 5,
  ArrowLeft: 6,
  ArrowRight: 7,
  KeyZ: 0,
  KeyX: 1,
  KeyA: 0,
  KeyS: 1,
  Tab: 2,
  Enter: 3,
  Space: 3,
  ShiftLeft: 2,
  ShiftRight: 2,
};

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || target.isContentEditable;
}

const FRAME_SIZE = 256 * 240;

export function useNes(canvasRef: React.RefObject<HTMLCanvasElement | null>) {
  const nesRef = useRef<NES | null>(null);
  const imageRef = useRef<ImageData | null>(null);
  const framebufferRef = useRef<Uint32Array | null>(null);
  const rafRef = useRef<number>(0);
  const romLoadedRef = useRef(false);

  const drawFrame = useCallback(() => {
    const canvas = canvasRef.current;
    const image = imageRef.current;
    const fb = framebufferRef.current;
    if (!canvas || !image || !fb) return;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const u32 = new Uint32Array(image.data.buffer);
    for (let i = 0; i < FRAME_SIZE; i++) {
      u32[i] = 0xff000000 | fb[i];
    }
    ctx.putImageData(image, 0, 0);
  }, [canvasRef]);

  const tick = useCallback(() => {
    if (nesRef.current && romLoadedRef.current) {
      nesRef.current.frame();
      drawFrame();
    }
    rafRef.current = requestAnimationFrame(tick);
  }, [drawFrame]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    canvas.width = 256;
    canvas.height = 240;

    const ctx = canvas.getContext("2d");
    if (ctx) {
      ctx.fillStyle = "#000";
      ctx.fillRect(0, 0, 256, 240);
      imageRef.current = ctx.createImageData(256, 240);
      framebufferRef.current = new Uint32Array(FRAME_SIZE);
    }

    const nes = new NES({
      onFrame: (framebuffer_24: number[]) => {
        const fb = framebufferRef.current;
        if (!fb) return;
        for (let i = 0; i < FRAME_SIZE; i++) {
          fb[i] = framebuffer_24[i] ?? 0;
        }
      },
    });
    nesRef.current = nes;

    rafRef.current = requestAnimationFrame(tick);

    const onKeyDown = (e: KeyboardEvent) => {
      if (isTypingTarget(e.target)) return;
      const btn = KEY_MAP[e.code];
      if (btn === undefined) return;
      e.preventDefault();
      e.stopPropagation();
      nesRef.current?.buttonDown(1, btn);
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (isTypingTarget(e.target)) return;
      const btn = KEY_MAP[e.code];
      if (btn === undefined) return;
      e.preventDefault();
      e.stopPropagation();
      nesRef.current?.buttonUp(1, btn);
    };

    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("keyup", onKeyUp, true);

    return () => {
      cancelAnimationFrame(rafRef.current);
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("keyup", onKeyUp, true);
      nesRef.current = null;
      romLoadedRef.current = false;
    };
  }, [canvasRef, tick]);

  const loadRom = useCallback(
    (data: Uint8Array) => {
      const nes = nesRef.current;
      if (!nes) throw new Error("Emulator not ready");
      const binary = uint8ToBinaryString(data);
      nes.loadROM(binary);
      romLoadedRef.current = true;
      for (let i = 0; i < 3; i++) nes.frame();
      drawFrame();
    },
    [drawFrame],
  );

  const reset = useCallback(() => {
    nesRef.current?.reloadROM();
    drawFrame();
  }, [drawFrame]);

  return { loadRom, reset };
};
