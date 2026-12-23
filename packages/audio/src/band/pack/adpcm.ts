/**
 * Four bits a sample, with a linear predictor for every block. A quarter of the size of plain PCM,
 * and unlike MP3 or AAC it adds no delay and no padding, so attacks stay on the beat and loops
 * close. A phone decodes a note in a millisecond or two.
 *
 * Block: twelve predictor weights as 16-bit numbers, then two samples to a byte. The step of the
 * four-bit codes adapts as in IMA ADPCM and carries over from block to block.
 */
const BLOCK = 2048;
const ORDER = 12;
const WEIGHT_SCALE = 4096;
const BLOCK_BYTES = ORDER * 2 + BLOCK / 2;
const INDEX = [-1, -1, -1, -1, 2, 4, 6, 8];
const STEPS = Float64Array.from({ length: 89 }, (_, i) =>
  i < 88 ? Math.floor(7 * 1.1 ** i) : 32767,
);
const MAX_INDEX = STEPS.length - 1;

/** What a code adds to the prediction, in steps. */
const CHANGE = Float64Array.from({ length: 16 }, (_, code) => {
  const size = (2 * (code & 7) + 1) / 8;
  return code & 8 ? -size : size;
});

export function decodeAdpcm(
  bytes: Uint8Array,
  length: number,
): Float32Array<ArrayBuffer> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out = new Float32Array(length);
  const weights = new Float64Array(ORDER);
  /** The last twelve values, the newest at `head`. */
  const past = new Float64Array(ORDER);
  let head = 0;
  let index = bytes[0];
  for (let from = 0, at = 1; from < length; from += BLOCK, at += BLOCK_BYTES) {
    for (let k = 0; k < ORDER; k++) {
      weights[k] = view.getInt16(at + k * 2, true) / WEIGHT_SCALE;
    }
    const count = Math.min(BLOCK, length - from);
    for (let i = 0; i < count; i++) {
      const pair = bytes[at + ORDER * 2 + (i >> 1)];
      const code = i & 1 ? pair >> 4 : pair & 15;
      let value = CHANGE[code] * STEPS[index];
      for (let k = 0; k < ORDER; k++) {
        value += weights[k] * past[(head + k) % ORDER];
      }
      value = clamp(value);
      head = (head + ORDER - 1) % ORDER;
      past[head] = value;
      index = nextIndex(index, code);
      out[from + i] = value / 32767;
    }
  }
  return out;
}

const clamp = (x: number) => Math.min(32767, Math.max(-32768, x));

const nextIndex = (index: number, code: number) =>
  Math.min(MAX_INDEX, Math.max(0, index + INDEX[code & 7]));

type Attempt = {
  codes: Uint8Array;
  past: number[];
  index: number;
  error: number;
};

export function encodeAdpcm(samples: Float32Array): Uint8Array<ArrayBuffer> {
  const blocks = Math.ceil(samples.length / BLOCK);
  const tail = samples.length - (blocks - 1) * BLOCK;
  const bytes = new Uint8Array(
    1 + (blocks - 1) * BLOCK_BYTES + ORDER * 2 + Math.ceil(tail / 2),
  );
  const view = new DataView(bytes.buffer);
  let past: number[] = Array(ORDER).fill(0);
  let index = 0;
  for (let b = 0; b < blocks; b++) {
    const block = samples.subarray(b * BLOCK, (b + 1) * BLOCK);
    // Which step to start from matters for a hit without a run-up.
    const starts = b ? [index] : [0, 16, 32, 48, 64, 80];
    let best: (Attempt & { weights: Int16Array; start: number }) | null = null;
    for (const weights of predictors(samples, b * BLOCK)) {
      for (const start of starts) {
        const attempt = encodeBlock(block, weights, past, start);
        if (!best || attempt.error < best.error) {
          best = { ...attempt, weights, start };
        }
      }
    }
    if (!best) break;
    if (!b) {
      bytes[0] = best.start;
    }
    const at = 1 + b * BLOCK_BYTES;
    best.weights.forEach((weight, k) =>
      view.setInt16(at + k * 2, weight, true),
    );
    best.codes.forEach((code, i) => {
      bytes[at + ORDER * 2 + (i >> 1)] |= i & 1 ? code << 4 : code;
    });
    ({ past, index } = best);
  }
  return bytes;
}

function encodeBlock(
  block: Float32Array,
  weights: Int16Array,
  before: readonly number[],
  start: number,
): Attempt {
  const past = [...before];
  const codes = new Uint8Array(block.length);
  let index = start;
  let error = 0;
  for (let i = 0; i < block.length; i++) {
    const wanted = block[i] * 32767;
    let guess = 0;
    for (let k = 0; k < ORDER; k++) {
      guess += (weights[k] / WEIGHT_SCALE) * past[k];
    }
    const off = wanted - guess;
    const size = Math.round((Math.abs(off) / STEPS[index]) * 4 - 0.5);
    const code = Math.min(7, Math.max(0, size)) | (off < 0 ? 8 : 0);
    // Added in the order of the decoder: the last bit of a sum depends on it.
    let value = CHANGE[code] * STEPS[index];
    for (let k = 0; k < ORDER; k++) {
      value += (weights[k] / WEIGHT_SCALE) * past[k];
    }
    value = clamp(value);
    past.unshift(value);
    past.pop();
    codes[i] = code;
    error += (wanted - value) ** 2;
    index = nextIndex(index, code);
  }
  return { codes, past, index, error };
}

/** Predictors worth trying: fitted ones of several lengths, and the plainest there are. */
function predictors(samples: Float32Array, from: number): Int16Array[] {
  const result = [[1], [2, -1], [1.8, -0.82]].map(quantize);
  const margin = BLOCK / 4;
  const start = Math.max(0, from - margin);
  const end = Math.min(samples.length, from + BLOCK + margin);
  const length = end - start;
  const windowed = new Float64Array(length);
  for (let i = 0; i < length; i++) {
    const edge = Math.min(1, (Math.min(i, length - 1 - i) + 1) / margin);
    windowed[i] = samples[start + i] * Math.sin((edge * Math.PI) / 2);
  }
  const correlation = Array.from({ length: ORDER + 1 }, (_, lag) => {
    let sum = 0;
    for (let i = lag; i < length; i++) {
      sum += windowed[i] * windowed[i - lag];
    }
    return sum;
  });
  if (correlation[0] <= 0) {
    return result;
  }
  for (const floor of [1e-7, 1e-5, 1e-3]) {
    correlation[0] *= 1 + floor;
    for (const weights of levinson(correlation, [2, 4, 8, ORDER])) {
      if (weights.every((weight) => Math.abs(weight) < 7.9)) {
        result.push(quantize(weights));
      }
    }
  }
  return result;
}

function quantize(weights: readonly number[]): Int16Array {
  const out = new Int16Array(ORDER);
  weights.forEach((weight, k) => {
    out[k] = Math.round(weight * WEIGHT_SCALE);
  });
  return out;
}

/** Levinson–Durbin; the predictors of the given lengths on the way. */
function levinson(r: readonly number[], wanted: readonly number[]) {
  const found: number[][] = [];
  let weights: number[] = [];
  let error = r[0];
  for (let n = 1; n < r.length; n++) {
    let k = r[n];
    for (let i = 0; i < weights.length; i++) {
      k -= weights[i] * r[n - 1 - i];
    }
    k /= error;
    const previous = weights;
    weights = [
      ...previous.map((weight, i) => weight - k * previous[n - 2 - i]),
      k,
    ];
    error *= 1 - k * k;
    if (wanted.includes(n)) {
      found.push(weights);
    }
  }
  return found;
}
