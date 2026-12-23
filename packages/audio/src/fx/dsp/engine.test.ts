import { describe, expect, test } from "bun:test";

import { mulberry32 } from "../../random";
import { FX_TYPES, fxKnobValue, fxParamList, type FxType } from "../modules";
import { createRig, createSlot, type FxSlot, type Rig } from "../rig";
import { click, play, RATE, roughness, sine, through } from "../test-signals";
import { RigEngine } from "./engine";
import { rms } from "./measure";
import { syncedDelayMs } from "./space";

const slotOf = (type: FxType, enabled = true) =>
  createSlot(type, {}, { enabled }) as FxSlot;

/** Something like a chord with noise, with silence in the middle. */
function busySignal(length: number, seed = 1): Float32Array<ArrayBuffer> {
  const rng = mulberry32(seed);
  return Float32Array.from({ length }, (_, i) => {
    const t = i / RATE;
    const rest = i > length * 0.5 && i < length * 0.6 ? 0 : 1;
    return (
      rest *
      (0.2 * Math.sin(2 * Math.PI * 110 * t) +
        0.15 * Math.sin(2 * Math.PI * 277 * t) +
        0.05 * (rng() * 2 - 1))
    );
  });
}

describe("bypass", () => {
  test("an empty rig and a rig with everything off are bit for bit transparent", () => {
    const input = Float32Array.from(busySignal(RATE / 2));
    for (const slots of [[], FX_TYPES.map((type) => slotOf(type, false))]) {
      const [left, right] = through(slots, input);
      expect(left).toEqual(input);
      expect(right).toEqual(input);
    }
  });

  test("switching any effect on and off does not click", () => {
    const input = sine(220, 0.2, RATE);
    for (const type of FX_TYPES) {
      const steady = Math.max(
        roughness(through([slotOf(type)], input)[0]),
        roughness(input),
      );
      const engine = new RigEngine(RATE, createRig([slotOf(type)]));
      const [out] = play(engine, input, (block) => {
        if (block % 40 === 20) engine.setEnabled(type, block % 80 !== 20);
      });
      expect(roughness(out)).toBeLessThan(steady * 1.5 + 6e-4);
    }
  });
});

describe("turning knobs", () => {
  test("a jump of any knob from end to end does not click", () => {
    const input = sine(220, 0.1, RATE / 2);
    for (const type of FX_TYPES) {
      for (const param of fxParamList(type)) {
        if (param.kind !== "number") continue;
        const ends = [param.min, param.max].map((value) =>
          roughness(
            through(
              [createSlot(type, { [param.id]: value }) as FxSlot],
              input,
            )[0],
          ),
        );
        const engine = new RigEngine(RATE, createRig([slotOf(type)]));
        const [out] = play(engine, input, (block) => {
          if (block % 40 === 20) {
            const up = block % 80 === 20;
            engine.setParam(type, param.id, up ? param.max : param.min);
          }
        });
        const allowed = Math.max(...ends, roughness(input)) * 1.6 + 5e-4;
        expect({
          knob: `${type}.${param.id}`,
          smooth: roughness(out) < allowed,
        }).toEqual({ knob: `${type}.${param.id}`, smooth: true });
      }
    }
  });

  test("another voice, cabinet or room fades over", () => {
    const input = sine(220, 0.1, RATE / 2);
    for (const [type, id, value] of [
      ["amp", "voice", "highgain"],
      ["cabinet", "cab", "bass-8x10"],
      ["reverb", "space", "hall"],
      ["wah", "mode", "pedal"],
      ["phaser", "stages", "8"],
    ] as const) {
      const before = slotOf(type);
      const after = createSlot(type, { [id]: value }) as FxSlot;
      const steady = Math.max(
        roughness(through([before], input)[0]),
        roughness(through([after], input)[0]),
      );
      const engine = new RigEngine(RATE, createRig([before]));
      const [out] = play(engine, input, (block) => {
        if (block === 60) engine.setParam(type, id, value);
      });
      expect(roughness(out)).toBeLessThan(steady * 1.6 + 2e-4);
      // The tail end is the new setting, not a mix.
      const wanted = through([after], input)[0].subarray(-4800);
      expect(rms(out.subarray(-4800)) / rms(wanted)).toBeCloseTo(1, 0);
    }
  });
});

describe("changing the order", () => {
  const drive = slotOf("overdrive");
  const amp = slotOf("amp");
  const cab = slotOf("cabinet");
  const delay = slotOf("delay");

  test("fades over without a click, also when changed again halfway", () => {
    const input = sine(220, 0.1, RATE);
    const rigs = [
      createRig([drive, amp, cab]),
      createRig([amp, drive, cab, delay]),
      createRig([cab]),
      createRig([]),
    ];
    const steady = Math.max(
      ...rigs.map((rig) => roughness(play(new RigEngine(RATE, rig), input)[0])),
    );
    const engine = new RigEngine(RATE, rigs[0]);
    const [out] = play(engine, input, (block) => {
      if (block === 50) engine.setRig(rigs[1]);
      if (block === 55) engine.setRig(rigs[2]);
      if (block === 58) engine.setRig(rigs[3]);
    });
    expect(roughness(out)).toBeLessThan(steady * 1.6);
    // The last one wins: an empty rig is transparent.
    expect(out.subarray(-9600)).toEqual(input.subarray(-9600));
  });

  test("the order matters", () => {
    const input = sine(220, 0.1, RATE / 2);
    const loud = createSlot("eq", { level: 9 });
    const [before] = through([loud, drive], input);
    const [after] = through([drive, loud], input);
    expect(rms(before)).toBeLessThan(rms(after) * 0.8);
  });
});

describe("delay", () => {
  const only = (params: object) =>
    createSlot("delay", { mix: 100, tone: 16000, ...params });

  test("repeats land on the exact sample", () => {
    for (const time of [20, 357, 380.5, 1999]) {
      const [out] = through([only({ time, feedback: 0 })], click(RATE * 2.2));
      const loudest = out.indexOf(Math.max(...sliceMax(out)));
      expect(loudest).toBe(Math.round((time / 1000) * RATE));
    }
  });

  test("each repeat is quieter by the feedback", () => {
    const [out] = through([only({ time: 100, feedback: 50 })], tone(0.02));
    const level = (n: number) =>
      rms(out.subarray(n * 4800 + 200, n * 4800 + 900));
    expect(level(2) / level(1)).toBeCloseTo(0.5, 1);
    expect(level(3) / level(2)).toBeCloseTo(0.5, 1);
  });

  test("follows the tempo", () => {
    expect(syncedDelayMs("1/8d", 126)).toBeCloseTo(357.14, 1);
    expect(syncedDelayMs("1/2", 40)).toBe(1500);
    const rig = createRig([only({ sync: "1/8", feedback: 0 })], 120);
    const [out] = play(new RigEngine(RATE, rig), click(RATE));
    expect(out.indexOf(Math.max(...sliceMax(out)))).toBe(RATE / 4);
  });

  test("spread sends the repeats from ear to ear", () => {
    const [left, right] = through(
      [only({ time: 100, feedback: 60, spread: 100 })],
      click(RATE / 2),
    );
    const around = (samples: Float32Array, n: number) =>
      rms(samples.subarray(n * 4800 - 50, n * 4800 + 200));
    expect(around(left, 1)).toBeGreaterThan(around(right, 1) * 100);
    expect(around(right, 2)).toBeGreaterThan(around(left, 2) * 100);
  });

  test("full feedback stays under control", () => {
    const [out] = through(
      [only({ time: 50, feedback: 95 })],
      busySignal(RATE * 5),
    );
    expect(out.every((x) => Math.abs(x) <= 0.9801)).toBe(true);
  });
});

/** A short burst of 1 kHz, then silence. */
function tone(sec: number): Float32Array {
  return sine(1000, 0.2, RATE).map((x, i) => (i < sec * RATE ? x : 0));
}

function* sliceMax(samples: Float32Array) {
  for (let i = 0; i < samples.length; i += 1024) {
    yield Math.max(...samples.subarray(i, i + 1024));
  }
}

describe("reverb", () => {
  test("falls by 60 dB in about the time on the knob", () => {
    for (const space of ["room", "hall", "plate", "spring"] as const) {
      for (const decay of [1, 3]) {
        const [out] = through(
          [createSlot("reverb", { space, decay, mix: 100, tone: 16000 })],
          busySignal(RATE * 5).map((x, i) => (i < RATE / 4 ? x : 0)),
        );
        const at = (sec: number) =>
          20 * Math.log10(rms(out.subarray(sec * RATE, (sec + 0.15) * RATE)));
        const from = 0.4;
        const span = decay * 0.5;
        const measured = (60 * span) / (at(from) - at(from + span));
        expect(measured).toBeGreaterThan(decay * 0.6);
        expect(measured).toBeLessThan(decay * 1.4);
      }
    }
  });

  test("the two ears hear different tails", () => {
    const [left, right] = through(
      [createSlot("reverb", { space: "hall", mix: 100 })],
      busySignal(RATE),
    );
    let same = 0;
    for (let i = 0; i < left.length; i++) same += left[i] * right[i];
    const alike = same / left.length / (rms(left) * rms(right));
    expect(Math.abs(alike)).toBeLessThan(0.3);
  });
});

describe("nothing breaks it", () => {
  const rng = mulberry32(20261223);

  function randomRig(): Rig {
    const count = Math.floor(rng() * 10);
    return createRig(
      Array.from({ length: count }, () => {
        const type = FX_TYPES[Math.floor(rng() * FX_TYPES.length)];
        const params = Object.fromEntries(
          fxParamList(type).map((param) => [
            param.id,
            param.kind === "choice"
              ? param.options[Math.floor(rng() * param.options.length)].value
              : // Mostly the ends of the scale, where filters and loops are at their worst.
                fxKnobValue(param, rng() < 0.6 ? Math.round(rng()) : rng()),
          ]),
        );
        return createSlot(type, params, { enabled: rng() < 0.85 }) as FxSlot;
      }),
      30 + rng() * 270,
    );
  }

  test("200 random rigs with random turns stay finite and under the ceiling", () => {
    const input = busySignal(RATE / 4, 5).map((x) => x * 4);
    for (let n = 0; n < 200; n++) {
      const rig = randomRig();
      const engine = new RigEngine(n % 3 ? RATE : 44100, rig, {
        stereo: n % 4 === 0,
      });
      const [left, right] = play(engine, input, (block) => {
        const slot = rig.chain[Math.floor(rng() * rig.chain.length)];
        if (slot && block % 3 === 0) {
          const params = fxParamList(slot.type);
          const param = params[Math.floor(rng() * params.length)];
          engine.setParam(
            slot.id,
            param.id,
            param.kind === "number"
              ? fxKnobValue(param, Math.round(rng()))
              : param.options[Math.floor(rng() * param.options.length)].value,
          );
        }
        if (block === 40) engine.setRig(randomRig());
        if (block === 50) engine.setTempo(rng() * 400);
      });
      for (const out of [left, right]) {
        expect(out.every((x) => Math.abs(x) <= 0.9801)).toBe(true);
      }
    }
  }, 60000);

  test("recovers from broken input", () => {
    const input = sine(220, 0.1, RATE);
    const clean = through([slotOf("amp"), slotOf("reverb")], input)[0];
    const broken = input.slice();
    broken[1000] = Number.NaN;
    broken[1001] = Number.POSITIVE_INFINITY;
    broken[1002] = 1e30;
    const [out] = through([slotOf("amp"), slotOf("reverb")], broken);
    expect(out.every(Number.isFinite)).toBe(true);
    expect(rms(out.subarray(-9600)) / rms(clean.subarray(-9600))).toBeCloseTo(
      1,
      1,
    );
  });

  test("bad values from a panel are ignored or moved into range", () => {
    const engine = new RigEngine(RATE, createRig([slotOf("amp")]));
    engine.setParam("amp", "gain", Number.NaN);
    engine.setParam("amp", "gain", 1e9);
    engine.setParam("amp", "voice", "nonsense");
    engine.setParam("amp", "constructor", 1);
    engine.setParam("nobody", "gain", 1);
    engine.setInputGain(Number.NaN);
    const [out] = play(engine, sine(220, 0.1, RATE / 4));
    expect(out.every(Number.isFinite)).toBe(true);
  });
});

describe("channels", () => {
  test("a stereo engine keeps the sides apart", () => {
    const engine = new RigEngine(RATE, createRig([slotOf("amp")]), {
      stereo: true,
    });
    const left = sine(220, 0.1, 4800);
    const right = new Float32Array(4800);
    engine.process(left, right, left, right);
    expect(rms(left)).toBeGreaterThan(0.01);
    expect(rms(right)).toBe(0);
  });

  test("chorus after the cabinet is wide, in front of the amp it stays mono", () => {
    const input = busySignal(RATE / 2);
    const side = (slots: FxSlot[]) => {
      const [left, right] = through(slots, input);
      return rms(left.map((x, i) => x - right[i])) / rms(left);
    };
    const [amp, cab, chorus] = [
      slotOf("amp"),
      slotOf("cabinet"),
      slotOf("chorus"),
    ];
    expect(side([amp, cab, chorus])).toBeGreaterThan(0.1);
    expect(side([chorus, amp, cab])).toBe(0);
  });

  test("the length of the blocks does not change the sound", () => {
    const slots = [slotOf("amp"), slotOf("cabinet"), slotOf("delay")];
    const input = busySignal(12800);
    const [whole] = through(slots, input);
    const engine = new RigEngine(RATE, createRig(slots));
    const out = new Float32Array(input.length);
    engine.process(input, null, out, new Float32Array(input.length));
    expect(out).toEqual(whole);
  });
});
