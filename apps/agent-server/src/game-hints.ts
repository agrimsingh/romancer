export type GameHint = {
  id: string;
  matchTitle?: string;
  title: string;
  ram: Array<{ label: string; addr: number; note: string }>;
  prg: Array<{ label: string; fileOffset: number; original: string; note: string }>;
};

export const GAME_HINTS: GameHint[] = [
  {
    id: "smb",
    matchTitle: "SUPER MARIO",
    title: "Super Mario Bros.",
    ram: [
      { label: "lives", addr: 0x075a, note: "Player lives (displayed value)" },
      { label: "coins", addr: 0x07d7, note: "Coin count" },
      { label: "world", addr: 0x075f, note: "World number" },
      { label: "level", addr: 0x075c, note: "Level within world" },
      { label: "powerup", addr: 0x0756, note: "0=small, 1=big, 2=fire" },
      { label: "timer_hundreds", addr: 0x07f8, note: "Timer hundreds digit" },
      { label: "timer_tens", addr: 0x07f9, note: "Timer tens digit" },
      { label: "timer_ones", addr: 0x07fa, note: "Timer ones digit" },
      { label: "invincibility", addr: 0x079d, note: "Star invincibility timer" },
    ],
    prg: [
      {
        label: "vertical_speed_table",
        fileOffset: 0x3f80,
        original: "a9 01",
        note: "Common area for jump physics tables in SMB1 US PRG",
      },
      {
        label: "enemy_stomp_points",
        fileOffset: 0xcb5c,
        original: "02",
        note: "Points awarded for stomping enemies",
      },
    ],
  },
  {
    id: "contra",
    matchTitle: "CONTRA",
    title: "Contra (USA)",
    ram: [
      { label: "p1_lives_display", addr: 0x0032, note: "Player 1 lives-related byte" },
      { label: "p2_lives_display", addr: 0x0033, note: "Player 2 lives-related byte" },
      { label: "stock_init_counter", addr: 0x003a, note: "Initialized to 3, but not the proven life decrement gate" },
      { label: "p1_weapon", addr: 0x00a6, note: "P1 current weapon" },
      { label: "p2_weapon", addr: 0x00b6, note: "P2 current weapon" },
    ],
    prg: [
      {
        label: "init_stocks",
        fileOffset: 0x1c453,
        original: "a9 03",
        note: "LDA #$03 before STA $3A — raise immediate for more starting stocks (e.g. a9 09)",
      },
      {
        label: "game_genie_sla_iuz_infinite_lives",
        fileOffset: 0x1da13,
        original: "d6 32",
        note: "Game Genie SLAIUZ: CPU $DA03 data $B5. Change D6 32 (DEC $32,X) to B5 32 to stop the player stock/life decrement.",
      },
      {
        label: "game_genie_le_iixz_spread_gun",
        fileOffset: 0x1dae2,
        original: "00",
        note: "Game Genie LEIIXZ: CPU $DAD2 data $03. Change 00 to 03 to start each new life with spread gun.",
      },
      {
        label: "game_genie_pe_iixz_machine_gun",
        fileOffset: 0x1dae2,
        original: "00",
        note: "Game Genie PEIIXZ: CPU $DAD2 data $01. Same weapon-init byte as spread gun, but machine gun.",
      },
      {
        label: "game_genie_ze_iixz_flame_thrower",
        fileOffset: 0x1dae2,
        original: "00",
        note: "Game Genie ZEIIXZ: CPU $DAD2 data $02. Same weapon-init byte as spread gun, but flame thrower.",
      },
      {
        label: "game_genie_ge_iixz_laser",
        fileOffset: 0x1dae2,
        original: "00",
        note: "Game Genie GEIIXZ: CPU $DAD2 data $04. Same weapon-init byte as spread gun, but laser.",
      },
      {
        label: "game_genie_gx_iiux_keep_weapons",
        fileOffset: 0x1dae3,
        original: "95",
        note: "Game Genie GXIIUX: CPU $DAD3 data $2C. Keep weapons after losing a life.",
      },
      {
        label: "old_wrong_stock_patch",
        fileOffset: 0x1cf99,
        original: "c6 3a",
        note: "Do not use for infinite lives. NOPing this was tested and did not prevent stock/life loss.",
      },
    ],
  },
];

export function matchGameHints(romTitle?: string): GameHint | null {
  if (!romTitle) return null;
  const upper = romTitle.toUpperCase();
  return GAME_HINTS.find((g) => g.matchTitle && upper.includes(g.matchTitle)) ?? null;
}

export function formatHints(hint: GameHint): string {
  const ram = hint.ram
    .map((r) => `  $${r.addr.toString(16).toUpperCase().padStart(4, "0")} — ${r.label}: ${r.note}`)
    .join("\n");
  const prg = hint.prg
    .map(
      (p) =>
        `  0x${p.fileOffset.toString(16).toUpperCase()} — ${p.label}: ${p.note} (was ${p.original})`,
    )
    .join("\n");
  return `${hint.title}\nRAM addresses:\n${ram}\n\nPRG hints:\n${prg}`;
}
