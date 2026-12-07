import type { Sex, Sprite } from "./types";

export const SPRITE_W = 24;
export const SPRITE_H = 48;

/** Adds a dark 1-pixel outline around every filled pixel. */
export function outlineSprite(s: Sprite, outlineColor = "#0A0E1A"): Sprite {
  const palette = [...s.palette];
  let oi = palette.indexOf(outlineColor);
  if (oi < 0) {
    palette.push(outlineColor);
    oi = palette.length - 1;
  }
  const pixels = [...s.pixels];
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= s.w || y >= s.h ? -1 : s.pixels[y * s.w + x]);
  for (let y = 0; y < s.h; y++) {
    for (let x = 0; x < s.w; x++) {
      if (s.pixels[y * s.w + x] !== -1) continue;
      if (at(x - 1, y) >= 0 || at(x + 1, y) >= 0 || at(x, y - 1) >= 0 || at(x, y + 1) >= 0) {
        pixels[y * s.w + x] = oi;
      }
    }
  }
  return { ...s, palette, pixels };
}

/** A procedurally drawn default avatar shown until the user scans their body. */
export function defaultSprite(sex: Sex = "other"): Sprite {
  const w = SPRITE_W;
  const h = SPRITE_H;
  const palette = ["#F1C27D", "#2B1B12", "#8E2F28", "#3A3632", "#F7F3EF", "#141824", "#FFFFFF"];
  const [SKIN, HAIR, SHIRT, PANTS, SHOES, EYE] = [0, 1, 2, 3, 4, 5];
  const px = new Array<number>(w * h).fill(-1);
  const set = (x: number, y: number, c: number) => {
    if (x >= 0 && y >= 0 && x < w && y < h) px[y * w + x] = c;
  };
  const cx = 11.5;

  // Head
  for (let y = 2; y <= 11; y++) {
    for (let x = 0; x < w; x++) {
      const dx = (x - cx) / 4.2;
      const dy = (y - 6.6) / 4.9;
      if (dx * dx + dy * dy <= 1) set(x, y, SKIN);
    }
  }
  // Hair
  for (let y = 1; y <= 4; y++) for (let x = 7; x <= 16; x++) if (px[y * w + x] === SKIN || y <= 2) set(x, y, HAIR);
  if (sex === "female") for (let y = 4; y <= 14; y++) { set(7, y, HAIR); set(16, y, HAIR); set(6, y + 1, HAIR); set(17, y + 1, HAIR); }
  set(10, 7, EYE);
  set(13, 7, EYE);
  // Neck
  for (let y = 12; y <= 13; y++) for (let x = 10; x <= 13; x++) set(x, y, SKIN);
  // Torso: shoulders taper to waist, flare slightly at hips
  for (let y = 14; y <= 27; y++) {
    const t = (y - 14) / 13;
    const half = y <= 22 ? 7 - t * 2.6 : 5 + (y - 22) * 0.25;
    for (let x = Math.round(cx - half); x <= Math.round(cx + half); x++) set(x, y, y >= 25 ? PANTS : SHIRT);
  }
  // Arms
  for (let y = 15; y <= 30; y++) {
    const c = y >= 24 ? SKIN : SHIRT;
    set(3, y, c); set(4, y, c);
    set(19, y, c); set(20, y, c);
  }
  // Legs
  for (let y = 28; y <= 44; y++) {
    for (let x = 7; x <= 10; x++) set(x, y, PANTS);
    for (let x = 13; x <= 16; x++) set(x, y, PANTS);
  }
  // Shoes
  for (let y = 45; y <= 46; y++) {
    for (let x = 6; x <= 10; x++) set(x, y, SHOES);
    for (let x = 13; x <= 17; x++) set(x, y, SHOES);
  }
  return outlineSprite({ w, h, palette, pixels: px, anchors: { headEnd: 12, shoulder: 14, waist: 22, hip: 26 } });
}

/** Organ positions as fractions of the sprite box, for X-ray mode. */
export const ORGANS = {
  mind: { x: 0.5, y: 0.12, shape: "brain" },
  heart: { x: 0.57, y: 0.37, shape: "heart" },
  energy: { x: 0.42, y: 0.4, shape: "bolt" },
  metabolism: { x: 0.5, y: 0.5, shape: "belly" },
  muscles: { x: 0.36, y: 0.7, shape: "muscle" },
  recovery: { x: 0.5, y: 0.28, shape: "lungs" },
} as const;
