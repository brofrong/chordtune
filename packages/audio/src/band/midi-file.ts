import { timeline } from "@chordtune/chord-sheet";

import { arrange } from "./arrange";
import type { BandNote, BandSong } from "./types";

const QUARTER = 480;
const DRUMS_CHANNEL = 9;
const STEEL_GUITAR = 25;
/** The shortest note; a hit of zero length is silent in many programs. */
const MIN_TICKS = 15;

/** A song as a Standard MIDI File (format 1): a track for tempo and meter, then one per part. */
export function songMidi(
  song: BandSong,
  names: {
    title: string;
    /** What to call the strumming written over the words. */
    chords: string;
  },
): Uint8Array<ArrayBuffer> {
  const { time, tracks } = arrange(song);
  const { clock, meters } = time;
  const bars = Math.ceil(clock.durationBars - 1e-6);

  const labels = new Map<number, string>();
  let section = -1;
  for (const event of timeline(song.doc, song.rhythms)) {
    const label = song.doc.sections[event.section]?.label;
    if (event.section !== section && label) {
      labels.set(Math.floor(event.start + 1e-6), label);
    }
    ({ section } = event);
  }

  const barTicks: number[] = [0];
  const timing: Event[] = [text(0, 0x03, names.title)];
  let microseconds = 0;
  let written = "";
  for (let bar = 0; bar < bars; bar++) {
    const at = barTicks[bar] ?? 0;
    const meter = meters.findLast((candidate) => candidate.bar <= bar);
    const [beats, unit] = meter?.time ?? [4, 4];
    const quarters = (beats * 4) / unit;
    const label = labels.get(bar);
    if (label) {
      timing.push(text(at, 0x06, label));
    }
    if (written !== `${beats}/${unit}`) {
      written = `${beats}/${unit}`;
      timing.push({
        at,
        bytes: [0xff, 0x58, 4, beats, Math.round(Math.log2(unit)), 24, 8],
      });
    }
    const length = clock.secAtBar(bar + 1) - clock.secAtBar(bar);
    const tempo = Math.min(0xffffff, Math.round((length / quarters) * 1e6));
    if (tempo > 0 && tempo !== microseconds) {
      microseconds = tempo;
      timing.push({
        at,
        bytes: [0xff, 0x51, 3, tempo >> 16, (tempo >> 8) & 255, tempo & 255],
      });
    }
    barTicks.push(at + Math.round(quarters * QUARTER));
  }
  const tickAt = (sec: number) => {
    const position = Math.min(bars, Math.max(0, clock.barAtSec(sec)));
    const bar = Math.min(bars - 1, Math.floor(position));
    const from = barTicks[bar] ?? 0;
    const to = barTicks[bar + 1] ?? from;
    return Math.round(from + (position - bar) * (to - from));
  };

  let channel = 0;
  const chunks = tracks
    // The strumming is there for songs without a guitar part, as in the player.
    .filter((track) => track.notes.length > 0 && !track.muted)
    .map((track) => {
      const drums = track.instrument === "drums";
      const on = drums ? DRUMS_CHANNEL : channel;
      if (!drums) {
        // More melodic parts than channels cannot happen in a song, but must not hit the drums.
        channel = (channel + (channel === DRUMS_CHANNEL - 1 ? 2 : 1)) % 16;
      }
      const program =
        song.parts.find((part) => part.id === track.id)?.program ??
        STEEL_GUITAR;
      return chunk([
        text(0, 0x03, track.name || names.chords),
        ...(drums ? [] : [{ at: 0, bytes: [0xc0 | on, program & 127] }]),
        { at: 0, bytes: [0xb0 | on, 7, byte(track.volume * 127)] },
        { at: 0, bytes: [0xb0 | on, 10, byte(64 + track.pan * 63)] },
        ...track.notes.flatMap((note) => hit(note, on, tickAt)),
      ]);
    });
  const all = [chunk(timing), ...chunks];
  const header = [6, 1, all.length, QUARTER];
  return Uint8Array.from([
    ...utf8("MThd"),
    0,
    0,
    ...header.flatMap((value) => [value >> 8, value & 255]),
    ...all.flat(),
  ]);
}

type Event = { at: number; bytes: number[] };

function hit(
  note: BandNote,
  channel: number,
  tickAt: (sec: number) => number,
): Event[] {
  if (note.midi < 0 || note.midi > 127) {
    return [];
  }
  const from = tickAt(note.time);
  const to = Math.max(from + MIN_TICKS, tickAt(note.end));
  const velocity = Math.max(1, byte(note.gain * 96));
  return [
    { at: from, bytes: [0x90 | channel, note.midi, velocity] },
    { at: to, bytes: [0x80 | channel, note.midi, 0] },
  ];
}

const byte = (value: number) => Math.max(0, Math.min(127, Math.round(value)));
/** Text as bytes. */
const utf8 = (value: string) => [...new TextEncoder().encode(value)];

function text(at: number, type: number, value: string): Event {
  const bytes = utf8(value);
  return { at, bytes: [0xff, type, ...variable(bytes.length), ...bytes] };
}

/** A number in groups of seven bits, all but the last marked. */
function variable(value: number): number[] {
  const bytes = [value & 127];
  for (let rest = value >> 7; rest > 0; rest >>= 7) {
    bytes.unshift((rest & 127) | 128);
  }
  return bytes;
}

const isRelease = ({ bytes }: Event) => ((bytes[0] ?? 0) & 0xf0) === 0x80;

function chunk(events: readonly Event[]): number[] {
  // At one moment a string is let go before it is hit again.
  const sorted = events.toSorted(
    (a, b) => a.at - b.at || Number(isRelease(b)) - Number(isRelease(a)),
  );
  const data: number[] = [];
  let now = 0;
  for (const { at, bytes } of sorted) {
    data.push(...variable(at - now), ...bytes);
    now = at;
  }
  data.push(0, 0xff, 0x2f, 0);
  const size = [24, 16, 8, 0].map((shift) => (data.length >> shift) & 255);
  return [...utf8("MTrk"), ...size, ...data];
}
