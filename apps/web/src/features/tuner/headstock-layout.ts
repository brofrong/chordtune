export const HEADSTOCK_WIDTH = 390;
export const HEADSTOCK_HEIGHT = 336;
export const NUT_Y = 252;
const NUT_HALF = 58;
const CENTRE = HEADSTOCK_WIDTH / 2;
const TOP = 40;
const BOTTOM = 204;

export type Peg = {
  side: "left" | "right";
  /** The knob to turn. */
  x: number;
  y: number;
  /** The post the string winds around. */
  postX: number;
  /** The string over the nut. */
  nutX: number;
  width: number;
};

/** Coordinates go into server-rendered attributes: whole hundredths are the same everywhere. */
const round = (value: number) => Math.round(value * 100) / 100;

export function pegRadius(count: number): number {
  const rows = Math.ceil(count / 2);
  return round(Math.min(31, ((BOTTOM - TOP) / Math.max(1, rows - 1)) * 0.42));
}

/**
 * Where the pegs of a guitar are, seen from the front: the thick strings on the left with the
 * thickest nearest to the nut, then around the top and down the right side.
 */
export function headstockPegs(count: number): Peg[] {
  const left = Math.ceil(count / 2);
  return Array.from({ length: count }, (_, index) => {
    const onLeft = index < left;
    const rows = onLeft ? left : count - left;
    // From the nut upwards.
    const row = onLeft ? index : count - 1 - index;
    const step = rows > 1 ? (BOTTOM - TOP) / (rows - 1) : 0;
    const spread = 2 * NUT_HALF - 16;
    // Posts lean in towards the top, so no string crosses another post.
    const inward = 52 - row * (18 / Math.max(1, rows - 1));
    return {
      side: onLeft ? "left" : "right",
      x: onLeft ? 48 : HEADSTOCK_WIDTH - 48,
      y: round(rows > 1 ? BOTTOM - row * step : (TOP + BOTTOM) / 2),
      postX: round(CENTRE + (onLeft ? -inward : inward)),
      nutX: round(
        CENTRE - spread / 2 + (count > 1 ? (spread * index) / (count - 1) : 0),
      ),
      width: round(4 - (2.4 * index) / Math.max(1, count - 1)),
    };
  });
}
