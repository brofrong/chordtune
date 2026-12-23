import { describe, expect, test } from "bun:test";

import {
  type StackParts,
  stackPolynomials,
  stackResponse,
  STACKS,
  ToneStack,
} from "./tone-stack";

type Complex = [number, number];

const mul = (a: Complex, b: Complex): Complex => [
  a[0] * b[0] - a[1] * b[1],
  a[0] * b[1] + a[1] * b[0],
];
const sub = (a: Complex, b: Complex): Complex => [a[0] - b[0], a[1] - b[1]];
const div = (a: Complex, b: Complex): Complex => {
  const d = b[0] ** 2 + b[1] ** 2;
  return [(a[0] * b[0] + a[1] * b[1]) / d, (a[1] * b[0] - a[0] * b[1]) / d];
};

/** The same circuit solved node by node, without the published formulas. */
function solveCircuit(
  p: StackParts,
  bass: number,
  middle: number,
  treble: number,
  hz: number,
): number {
  const w = 2 * Math.PI * hz;
  const l = Math.exp((bass - 1) * 3.4);
  // Nodes: treble top, slope, treble bottom, middle top, middle wiper, output.
  const [A, B, C, E, W, OUT, GROUND, INPUT] = [0, 1, 2, 3, 4, 5, -1, -2];
  const matrix: Complex[][] = Array.from({ length: 6 }, () =>
    Array.from({ length: 7 }, (): Complex => [0, 0]),
  );
  const join = (from: number, to: number, y: Complex) => {
    for (const [here, there] of [
      [from, to],
      [to, from],
    ]) {
      if (here < 0) continue;
      const row = matrix[here];
      row[here] = [row[here][0] + y[0], row[here][1] + y[1]];
      if (there >= 0) row[there] = sub(row[there], y);
      if (there === INPUT) row[6] = [row[6][0] + y[0], row[6][1] + y[1]];
    }
  };
  const resistor = (ohm: number): Complex => [1 / Math.max(ohm, 1e-3), 0];
  const capacitor = (farad: number): Complex => [0, w * farad];
  join(INPUT, A, capacitor(p.c1));
  join(INPUT, B, resistor(p.slope));
  join(B, C, capacitor(p.c2));
  join(B, W, capacitor(p.c3));
  join(A, OUT, resistor((1 - treble) * p.treble));
  join(OUT, C, resistor(treble * p.treble));
  join(C, E, resistor(l * p.bass));
  join(E, W, resistor((1 - middle) * p.middle));
  join(W, GROUND, resistor(middle * p.middle));

  for (let i = 0; i < 6; i++) {
    const pivot = matrix
      .slice(i)
      .reduce(
        (best, row, k) =>
          Math.hypot(...row[i]) > Math.hypot(...matrix[best][i]) ? i + k : best,
        i,
      );
    [matrix[i], matrix[pivot]] = [matrix[pivot], matrix[i]];
    for (let r = 0; r < 6; r++) {
      if (r === i) continue;
      const factor = div(matrix[r][i], matrix[i][i]);
      for (let c = i; c < 7; c++) {
        matrix[r][c] = sub(matrix[r][c], mul(factor, matrix[i][c]));
      }
    }
  }
  return Math.hypot(...div(matrix[OUT][6], matrix[OUT][OUT]));
}

const db = (gain: number) => 20 * Math.log10(gain);
const FREQUENCIES = [60, 120, 250, 500, 1000, 2000, 4000, 8000];
const SETTINGS = [
  [0.5, 0.5, 0.5],
  [0.2, 0.9, 0.7],
  [1, 0.1, 1],
  [0.8, 0.3, 0.1],
];

describe("passive tone stack", () => {
  test("agrees with the circuit solved node by node within 0.01 dB", () => {
    for (const parts of Object.values(STACKS)) {
      for (const [bass, middle, treble] of SETTINGS) {
        const polynomials = stackPolynomials(parts, bass, middle, treble);
        for (const hz of FREQUENCIES) {
          expect(db(stackResponse(polynomials, hz))).toBeCloseTo(
            db(solveCircuit(parts, bass, middle, treble, hz)),
            2,
          );
        }
      }
    }
  });

  test("the digital filter follows the analogue one within 0.1 dB at the raised rate", () => {
    const rate = 384000;
    for (const parts of Object.values(STACKS)) {
      const flat = stackPolynomials(parts, 0.5, 0.5, 0.5);
      const makeup =
        [100, 200, 400, 800, 1600, 3200].reduce(
          (sum, hz) => sum - db(stackResponse(flat, hz)),
          0,
        ) / 6;
      for (const [bass, middle, treble] of SETTINGS) {
        const stack = new ToneStack(parts, rate);
        stack.set(bass, middle, treble);
        const impulse = new Float64Array(65536);
        impulse[0] = 1;
        stack.run(impulse, impulse.length);
        const polynomials = stackPolynomials(parts, bass, middle, treble);
        for (const hz of FREQUENCIES) {
          let re = 0;
          let im = 0;
          for (let i = 0; i < impulse.length; i++) {
            const a = (2 * Math.PI * hz * i) / rate;
            re += impulse[i] * Math.cos(a);
            im += impulse[i] * Math.sin(a);
          }
          const wanted = db(stackResponse(polynomials, hz)) + makeup;
          expect(Math.abs(db(Math.hypot(re, im)) - wanted)).toBeLessThan(0.1);
        }
      }
    }
  });

  test("a Fender-like network scoops the middle at noon", () => {
    const at = (hz: number) =>
      db(stackResponse(stackPolynomials(STACKS.american, 0.5, 0.5, 0.5), hz));
    expect(at(100) - at(450)).toBeGreaterThan(5);
    expect(at(4000) - at(450)).toBeGreaterThan(5);
  });
});
