declare module "jsnes" {
  export class NES {
    constructor(opts: { onFrame: (framebuffer_24: number[]) => void });
    loadROM(data: string | Uint8Array | number[]): void;
    reloadROM(): void;
    frame(): void;
    buttonDown(player: number, button: number): void;
    buttonUp(player: number, button: number): void;
  }
}
