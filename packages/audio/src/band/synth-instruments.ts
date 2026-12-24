import { midiToHz } from "../pitch";
import { renderString, STRING_RATE, type StringTouch } from "../string-synth";
import type { ScheduledNote } from "../strum-schedule";
import { ELECTRIC_RATE, renderElectricString } from "./electric-string";
import type { SoundId } from "./sounds";
import { drumOf, renderDrum } from "./synth-drums";
import { renderStruck, renderWave, WAVE_RATE } from "./synth-waves";
import { type Instrument, PLAIN, type Tone } from "./tone";

const TAKES = 3;
/** Brightness of a plain hit, and how fast it grows with the force. */
const HIT_HZ = 4900;
const HIT_BRIGHTNESS = 1.8;

export function touchOf(note: ScheduledNote): StringTouch {
  if (note.dead) {
    return note.dampAll ? "slap" : "dead";
  }
  if (note.muted) {
    return "palm";
  }
  return note.legato ? "legato" : "pick";
}

export const acousticGuitar: Instrument = {
  sustained: false,
  tones(note, hit) {
    const touch = touchOf(note);
    const take = hit % TAKES;
    const midi = touch === "slap" ? 0 : note.midi;
    return [
      {
        ...PLAIN,
        sample: {
          key: `acoustic:${midi}:${touch}:${take}`,
          rate: STRING_RATE,
          loop: null,
          read: () => renderString(midiToHz(midi), { touch, take }),
        },
        rate: 1,
        gain: note.gain,
        attack: 0,
        release: 0.03,
        cutoff: note.dead ? 5100 : HIT_HZ * note.gain ** HIT_BRIGHTNESS,
      },
    ];
  },
};

export const electricGuitar: Instrument = {
  sustained: false,
  tones(note, hit) {
    const touch = touchOf(note);
    const take = hit % 2;
    // Neighbouring frets share a string: half the work and half the memory.
    const midi = note.midi & ~1;
    return [
      {
        ...PLAIN,
        sample: {
          key: `electric:${midi}:${touch}:${take}`,
          rate: ELECTRIC_RATE,
          loop: null,
          read: () => renderElectricString(midiToHz(midi), { touch, take }),
        },
        rate: 2 ** ((note.midi - midi) / 12),
        gain: note.gain,
        attack: 0,
        release: 0.025,
      },
    ];
  },
};

const stringBass: Instrument = {
  sustained: false,
  tones: (note, hit) =>
    electricGuitar.tones(note, hit).map((tone) => ({
      ...tone,
      gain: tone.gain * 1.6,
      cutoff: 1100 * note.gain ** 1.5,
      release: 0.05,
    })),
};

const synthDrums: Instrument = {
  sustained: false,
  tones(note) {
    return [
      {
        ...PLAIN,
        sample: {
          key: `drum:${note.midi}`,
          rate: WAVE_RATE,
          loop: null,
          read: () => renderDrum(note.midi),
        },
        rate: 1,
        gain: 0.4 * note.gain,
        attack: 0,
        oneShot: true,
        choke: drumOf(note.midi).choke ?? null,
      },
    ];
  },
};

type Wave = {
  harmonic: (h: number, hz: number) => number;
  spread?: number;
  attack: number;
  release: number;
};

const rolloff = (hz: number, corner: number) => 1 / (1 + (hz / corner) ** 2);

const WAVES = {
  strings: {
    harmonic: (h, hz) => (1 / h) * rolloff(hz, 3000),
    spread: 14,
    attack: 0.09,
    release: 0.28,
  },
  pad: {
    harmonic: (h, hz) => h ** -1.5 * rolloff(hz, 2200),
    spread: 20,
    attack: 0.12,
    release: 0.6,
  },
  organ: {
    harmonic: (h) => [0, 1, 0.8, 0.6, 0.5, 0, 0.3, 0, 0.25][h] ?? 0,
    attack: 0.008,
    release: 0.05,
  },
  lead: {
    harmonic: (h, hz) => (1 / h) * rolloff(hz, 3500),
    spread: 5,
    attack: 0.01,
    release: 0.08,
  },
  voice: {
    harmonic: (h, hz) =>
      h ** -1.2 *
      (0.15 +
        Math.exp(-(((hz - 450) / 280) ** 2)) +
        0.4 * Math.exp(-(((hz - 950) / 300) ** 2))),
    spread: 10,
    attack: 0.06,
    release: 0.15,
  },
  brass: {
    harmonic: (h, hz) => h ** -0.8 * rolloff(hz, 2400),
    spread: 6,
    attack: 0.04,
    release: 0.1,
  },
  reed: {
    harmonic: (h, hz) => (h % 2 ? 1 : 0.6) * h ** -0.9 * rolloff(hz, 2600),
    attack: 0.03,
    release: 0.09,
  },
  flute: {
    harmonic: (h) => [0, 1, 0.35, 0.12, 0.04][h] ?? 0,
    attack: 0.05,
    release: 0.12,
  },
} satisfies Partial<Record<SoundId, Wave>> as Partial<Record<SoundId, Wave>>;

function held(sound: SoundId, wave: Wave): Instrument {
  return {
    sustained: true,
    tones({ midi, gain }): Tone[] {
      return [
        {
          ...PLAIN,
          sample: {
            key: `wave:${sound}:${midi}`,
            rate: WAVE_RATE,
            loop: [0, 2],
            read: () => renderWave(midiToHz(midi), wave),
          },
          rate: 1,
          gain,
          attack: wave.attack,
          release: wave.release,
        },
      ];
    },
  };
}

type Struck = {
  sec: number;
  release: number;
  partials: (midi: number) => { ratio: number; amp: number; decay: number }[];
};

const STRUCK: Partial<Record<SoundId, Struck>> = {
  piano: {
    sec: 4,
    release: 0.2,
    partials: (midi) =>
      Array.from({ length: 14 }, (_, i) => {
        const h = i + 1;
        return {
          ratio: h * Math.sqrt(1 + 3e-4 * h * h),
          amp: h ** -1.15,
          decay: (2.4 * 2 ** ((60 - midi) / 24)) / (1 + 0.35 * i),
        };
      }),
  },
  epiano: {
    sec: 4,
    release: 0.15,
    partials: (midi) => {
      const life = 2 ** ((60 - midi) / 30);
      return [
        { ratio: 1, amp: 1, decay: 1.8 * life },
        { ratio: 2, amp: 0.12, decay: life },
        { ratio: 3, amp: 0.1, decay: 0.6 * life },
        { ratio: 14, amp: 0.12, decay: 0.12 },
      ];
    },
  },
  mallets: {
    sec: 3,
    release: 0.3,
    partials: (midi) => [
      { ratio: 1, amp: 1, decay: 1.4 * 2 ** ((72 - midi) / 24) },
      { ratio: 4, amp: 0.25, decay: 0.3 },
      { ratio: 10, amp: 0.08, decay: 0.08 },
    ],
  },
  plucked: {
    sec: 2,
    release: 0.1,
    partials: (midi) =>
      Array.from({ length: 12 }, (_, i) => ({
        ratio: i + 1,
        amp: 1 / (i + 1),
        decay: (0.9 * 2 ** ((60 - midi) / 24)) / (1 + 0.3 * i),
      })),
  },
};

function struck(
  sound: SoundId,
  { sec, release, partials }: Struck,
): Instrument {
  return {
    sustained: false,
    tones({ midi, gain }) {
      return [
        {
          ...PLAIN,
          sample: {
            key: `struck:${sound}:${midi}`,
            rate: WAVE_RATE,
            loop: null,
            read: () =>
              renderStruck(midiToHz(midi), { sec, partials: partials(midi) }),
          },
          rate: 1,
          gain: gain * 1.4,
          release,
        },
      ];
    },
  };
}

/** Sounds made on the spot: leads, pads, and stand-ins for samples that have not come. */
export function synthInstrument(sound: SoundId): Instrument {
  switch (sound) {
    case "guitar":
      return acousticGuitar;
    case "electric":
      return electricGuitar;
    case "drums":
    case "drums-rock":
      return synthDrums;
    case "bass":
    case "bass-pick":
    case "bass-synth":
    case "contrabass":
      return stringBass;
  }
  const wave = WAVES[sound];
  if (wave) {
    return held(sound, wave);
  }
  const hit = STRUCK[sound === "clavinet" ? "plucked" : sound];
  return hit ? struck(sound, hit) : held("lead", WAVES.lead as Wave);
}
