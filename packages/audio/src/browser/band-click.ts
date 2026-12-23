import { renderStruck, WAVE_RATE } from "../band/synth-waves";

const LEVEL = 2.2;

export type ClickTrack = {
  /** A metronome click, heard only while the metronome is on. */
  play(at: number, accent: boolean): void;
  /** A click of the count-in, always heard. */
  count(at: number, accent: boolean): void;
  setAudible(on: boolean): void;
  cancelAfter(at: number): void;
};

/** A wood block, higher on the first beat. It ticks silently when off, so it is on at once. */
export function createClickTrack(
  context: BaseAudioContext,
  destination: AudioNode,
): ClickTrack {
  const [high, low] = [1660, 1250].map((hz) => {
    const samples = renderStruck(hz, {
      sec: 0.11,
      partials: [
        { ratio: 1, amp: 1, decay: 0.014 },
        { ratio: 1.52, amp: 0.5, decay: 0.008 },
        { ratio: 2.9, amp: 0.25, decay: 0.003 },
      ],
    });
    const buffer = context.createBuffer(1, samples.length, WAVE_RATE);
    buffer.copyToChannel(samples, 0);
    return buffer;
  });
  const metronome = context.createGain();
  metronome.gain.value = 0;
  metronome.connect(destination);
  const count = context.createGain();
  count.gain.value = LEVEL;
  count.connect(destination);
  const planned = new Map<AudioBufferSourceNode, number>();

  const click = (to: AudioNode, at: number, accent: boolean) => {
    const source = context.createBufferSource();
    source.buffer = accent ? high : low;
    source.connect(to);
    source.onended = () => planned.delete(source);
    source.start(at);
    planned.set(source, at);
  };

  return {
    play: (at, accent) => click(metronome, at, accent),
    count: (at, accent) => click(count, at, accent),
    setAudible(on) {
      metronome.gain.setTargetAtTime(
        on ? LEVEL : 0,
        context.currentTime,
        0.005,
      );
    },
    cancelAfter(at) {
      for (const [source, start] of planned) {
        if (start >= at - 1e-3) {
          source.stop();
          planned.delete(source);
        }
      }
    },
  };
}
