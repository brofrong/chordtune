import { rigPreset } from "../fx/presets";
import { canProcessLive, createRigNode } from "./fx-node";

const PROBE_PRESET = "classic-rock";
const RATE = 48000;
/** The first part warms the engine up and is not counted by itself, so the probe is short. */
const PROBE_SEC = 1.5;
/** The share of the audio thread amps may take; the rest is for the band and for bad moments. */
const SHARE = 0.4;
const MAX_ENGINES = 6;
const PATIENCE_MS = 2500;

let measured: Promise<number> | null = null;

/**
 * How many amp engines can run at once here, at least one. Measured by rendering a little of one
 * away from the page and the speakers, once per visit.
 */
export function measureRigBudget(): Promise<number> {
  measured ??= Promise.race([
    probe().catch(() => 1),
    new Promise<number>((resolve) => setTimeout(resolve, PATIENCE_MS, 1)),
  ]);
  return measured;
}

async function probe(): Promise<number> {
  const rig = rigPreset(PROBE_PRESET)?.rig;
  if (!rig || !canProcessLive()) {
    return 1;
  }
  const context = new OfflineAudioContext(2, PROBE_SEC * RATE, RATE);
  const source = context.createOscillator();
  source.type = "sawtooth";
  source.frequency.value = 110;
  const level = context.createGain();
  level.gain.value = 0.3;
  const node = await createRigNode(context, rig);
  source.connect(level).connect(node.input);
  node.output.connect(context.destination);
  source.start();
  const from = performance.now();
  await context.startRendering();
  const share = (performance.now() - from) / 1000 / PROBE_SEC;
  node.dispose();
  return Math.min(MAX_ENGINES, Math.max(1, Math.floor(SHARE / share)));
}
