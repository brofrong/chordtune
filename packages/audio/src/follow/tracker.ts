import type { FollowFrame } from "./features";
import { LOWEST_MIDI } from "./features";
import { OnsetDetector } from "./onsets";
import type { FollowEvent, FollowState, FollowStatus } from "./types";

/**
 * Turns frames into evidence. Evidence and costs share a unit: a beat of a completely different
 * chord, or one completely different note. A jump that costs 2 therefore wins once two units
 * contradict the place the song was in, whatever the tempo.
 */
export type Ear = {
  /** Sounds that events are compared with; an event without one fits anything a little. */
  soundOf(event: FollowEvent): number;
  /** Fills `mismatch` for every sound, 0…1, and says how much this frame counts. */
  listen(
    frame: FollowFrame,
    context: { sinceOnset: number; dt: number; beatSec: number },
  ): { weight: number; clarity: number; chord: string | null };
  readonly mismatch: ArrayLike<number>;
};

export type Costs = {
  next: number;
  /** Leaving right after the start costs this much, falling to 0 at the written length. */
  early: number;
  /** A change nobody struck: a soft strum lost under the voice, a hammer-on. */
  noOnset: number;
  /** A stroke that did not move the song. */
  stay: number;
  /** Per unit after the written length while playing goes on: a wrong chord does not hold the song. */
  overstay: number;
  skip: number;
  line: number;
  section: number;
  anywhere: number;
  /** Lead a jump needs before it is shown, on top of its cost. */
  showJump: number;
  /** Equal neighbours are one held sound that only the clock divides. */
  mergeEqual: boolean;
  /** Units of bad fit until the player counts as lost. */
  lost: number;
};

/** Extra for each doubling of the distance in lines, so the nearest of equal places wins. */
const DISTANCE_COST = 0.12;
/** Leaving out an event is a common slip, each further one is less likely… */
const SKIP_MORE = 0.6;
/** …and so is going back a little, unless it is to start the line again. */
const GO_BACK = 0.8;
/** People pause before they go back. */
const AFTER_PAUSE = 0.55;
/** Before anything was recognised a jump is as unlikely as in the middle of a line. */
const COLD_START = 1;
const BEAM = 6;
const PER_SEGMENT = 3;
const NO_SOUND_MISMATCH = 0.3;

const DEFAULT_BEAT_SEC = 0.6;
const MIN_BEAT_SEC = 0.25;
const MAX_BEAT_SEC = 2;
const TEMPO_GAIN = 0.35;
/** A length further off than this is a pause or a slip, not a tempo. */
const TEMPO_RANGE = 1.7;

const START_SEC = 0.3;
const SILENT_SEC = 0.6;
const FIT_TAU = 1.5;
const STEADY_TAU_SEC = 0.2;
/** Below this the sound is speech or handling noise. */
const STEADY_ENOUGH = 0.24;
/** Hiss sounds on most semitones at once, six strings on a third of them. */
const HISS_PITCHES = 34;
const HISS_STRENGTH = 0.3;
/** Semitones from a string to its overtones. */
const OVERTONES = [12, 19, 24, 28, 31, 34, 36];
const NOTE_STRENGTH = 0.45;

type EntryKind = "line" | "section" | "anywhere";

/** An event, or a run of events that sound the same. */
type Segment = {
  first: number;
  beat: number;
  beats: number;
  /** Index of the sound the ear knows, −1 when the event has none. */
  sound: number;
};

type Entry = { segment: number; offset: number; kind: EntryKind; line: number };

type Hypothesis = {
  segment: number;
  cost: number;
  entered: number;
  /** Beats played since the start of the segment. */
  clock: number;
  /** Seconds the clock ran since the segment was entered, and the beats it started from. */
  played: number;
  offset: number;
  beatSec: number;
  /** Tempo observations behind `beatSec`. */
  observed: number;
  /** Running share of mismatch, 0 is a perfect fit. */
  misfit: number;
  /** Changes with every jump: hypotheses with the same path only moved forward since. */
  path: number;
};

export type TrackerOptions = {
  events: readonly FollowEvent[];
  ear: Ear;
  costs: Costs;
  bpm?: number;
  sensitivity?: number;
};

/**
 * Beam search over the places in the song. Every stroke may begin the next event, or with a
 * cost any other; the frames in between tell which of the guesses was right.
 */
export class Tracker {
  private readonly events: readonly FollowEvent[];
  private readonly segments: Segment[] = [];
  private readonly entries: Entry[] = [];
  private readonly lines: number[];
  private readonly ear: Ear;
  private readonly costs: Costs;
  private readonly onsets: OnsetDetector;
  private readonly startBeatSec: number;

  private hypotheses: Hypothesis[] = [];
  private shown!: Hypothesis;
  private paths = 0;
  private started = false;
  private matched = 0;
  private silentSince = 0;
  private lastTime = 0;
  private misfits = 0;
  private confidence = 0;
  private steady = 0;
  private playing = false;

  constructor({ events, ear, costs, bpm, sensitivity }: TrackerOptions) {
    this.onsets = new OnsetDetector(sensitivity);
    this.events = events;
    this.ear = ear;
    this.costs = costs;
    this.startBeatSec = bpm ? 60 / bpm : DEFAULT_BEAT_SEC;
    this.lines = [];
    let line = -1;
    let lineKey = "";
    events.forEach((event, index) => {
      const sound = ear.soundOf(event);
      const previous = events[index - 1];
      const key = `${event.section}/${event.line}`;
      const newLine = index === 0 || key !== lineKey;
      const newSection = index === 0 || event.section !== previous?.section;
      if (newLine) {
        line += 1;
        lineKey = key;
      }
      this.lines.push(line);
      const last = this.segments.at(-1);
      if (last && costs.mergeEqual && last.sound === sound) {
        last.beats = event.beat + event.beats - last.beat;
      } else {
        this.segments.push({
          first: index,
          beat: event.beat,
          beats: event.beats,
          sound,
        });
      }
      const segment = this.segments.length - 1;
      const start = this.segments[segment];
      if (newLine || start.first === index) {
        this.entries.push({
          segment,
          offset: event.beat - start.beat,
          kind: newSection ? "section" : newLine ? "line" : "anywhere",
          line,
        });
      }
    });
    this.restart(0, 0);
  }

  seek(eventId: number): void {
    const index = this.events.findIndex((event) => event.id === eventId);
    if (index < 0) {
      return;
    }
    const beat = this.events[index].beat;
    const segment = this.segments.findLastIndex((s) => s.first <= index);
    this.restart(segment, beat - this.segments[segment].beat);
  }

  reset(): void {
    this.onsets.reset();
    this.restart(0, 0);
  }

  private restart(segment: number, offset: number) {
    this.shown = {
      segment,
      cost: 0,
      entered: this.lastTime,
      clock: offset,
      offset,
      played: 0,
      beatSec: this.shown?.beatSec ?? this.startBeatSec,
      observed: this.shown?.observed ?? 0,
      misfit: 0,
      path: ++this.paths,
    };
    this.hypotheses = [this.shown];
    this.started = false;
    this.matched = 0;
    this.misfits = 0;
    this.confidence = 0;
  }

  push(frame: FollowFrame): FollowState {
    const dt = Math.min(0.1, Math.max(0, frame.time - this.lastTime));
    this.lastTime = frame.time;
    if (this.segments.length === 0) {
      return this.state(frame, null);
    }
    if (!frame.silent) {
      this.silentSince = frame.time;
      this.steady +=
        (frame.steady - this.steady) * Math.min(1, dt / STEADY_TAU_SEC);
    }
    this.playing =
      !frame.silent && this.steady > STEADY_ENOUGH && !isHiss(frame);
    const gapBefore = frame.time - this.onsets.last;
    const onset = this.playing && this.onsets.push(frame.time, frame.flux);
    const beatSec = this.shown.beatSec;
    const heard = this.ear.listen(frame, {
      sinceOnset: frame.time - this.onsets.last,
      dt,
      beatSec,
    });
    const hold = this.holdSeconds(beatSec);
    const holding = frame.time - this.onsets.last > hold;

    this.advanceClocks(dt, holding);
    if (this.playing) {
      this.weigh(heard.weight, onset);
      this.branch(frame.time, onset, gapBefore > hold);
      this.prune();
      this.choose(dt, heard);
    }
    return this.state(frame, heard.chord, holding);
  }

  private holdSeconds(beatSec: number): number {
    const usual = this.onsets.usualGap ?? beatSec;
    return Math.min(4.6 * beatSec, Math.max(1.3 * beatSec, 1.5 * usual));
  }

  private advanceClocks(dt: number, holding: boolean) {
    if (!this.started || holding) {
      return;
    }
    for (const h of this.hypotheses) {
      h.played += dt;
      h.clock = Math.min(
        this.segments[h.segment].beats,
        h.clock + dt / h.beatSec,
      );
    }
  }

  private weigh(weight: number, onset: boolean) {
    const { costs, ear } = this;
    const keep = Math.exp(-weight / FIT_TAU);
    for (const h of this.hypotheses) {
      const segment = this.segments[h.segment];
      const miss =
        segment.sound < 0 ? NO_SOUND_MISMATCH : ear.mismatch[segment.sound];
      h.cost += weight * miss + (onset ? costs.stay : 0);
      h.misfit = h.misfit * keep + miss * (1 - keep);
      const late = (h.played / h.beatSec + h.offset) / segment.beats;
      if (late > 1.1 && !onset) {
        h.cost += weight * costs.overstay;
      }
    }
  }

  private branch(time: number, onset: boolean, afterPause: boolean) {
    const { hypotheses, segments, costs } = this;
    const count = hypotheses.length;
    // Jumps start from where the player was, so look before the guesses about what is next join.
    let best = hypotheses[0];
    for (const h of hypotheses) {
      if (h.cost < best.cost) {
        best = h;
      }
    }
    for (let i = 0; i < count; i++) {
      const h = hypotheses[i];
      if (h.segment + 1 >= segments.length || time - h.entered < 0.1) {
        continue;
      }
      const share = Math.min(1, h.clock / segments[h.segment].beats);
      // Until the tempo is known the clock says little about when a chord should end.
      const trust = h.observed > 1 ? 1 : 0.4;
      const cost =
        h.cost +
        costs.next +
        costs.early * trust * (1 - share) ** 2 +
        (onset ? -costs.stay : costs.noOnset);
      this.enter(h, h.segment + 1, 0, cost, time, h.path);
    }
    if (!onset) {
      return;
    }
    const from = best.segment;
    const line = this.lineOf(best);
    const discount = !this.started ? COLD_START : afterPause ? AFTER_PAUSE : 1;
    for (const entry of this.entries) {
      if (entry.segment === from + 1) {
        continue;
      }
      const away = Math.abs(entry.segment - from);
      const back = entry.segment <= from && entry.kind === "anywhere";
      const slip =
        costs.skip + SKIP_MORE * Math.max(0, away - 2) + (back ? GO_BACK : 0);
      const base = Math.min(slip, costs[entry.kind]);
      const lines = Math.abs(entry.line - line);
      const cost =
        best.cost -
        costs.stay +
        discount * (base + DISTANCE_COST * Math.log2(1 + lines));
      this.enter(best, entry.segment, entry.offset, cost, time, null);
    }
  }

  private lineOf(h: Hypothesis): number {
    return this.lines[this.eventAt(h)];
  }

  /** Adds a hypothesis that begins `segment` now, unless the segment holds better ones. */
  private enter(
    from: Hypothesis,
    segment: number,
    offset: number,
    cost: number,
    time: number,
    path: number | null,
  ) {
    const { hypotheses } = this;
    let worst: Hypothesis | null = null;
    let inside = 0;
    for (const h of hypotheses) {
      if (h.segment !== segment) {
        continue;
      }
      inside += 1;
      if (!worst || h.cost > worst.cost) {
        worst = h;
      }
    }
    if (inside >= PER_SEGMENT && worst && worst.cost <= cost) {
      return;
    }
    let { beatSec, observed } = from;
    if (path !== null && this.started) {
      const length = this.segments[from.segment].beats - from.offset;
      const seen = from.played / Math.max(0.25, length);
      const ratio = seen / beatSec;
      const range = observed < 2 ? 2.5 : TEMPO_RANGE;
      if (ratio > 1 / range && ratio < range) {
        const gain = Math.max(TEMPO_GAIN, 1 / (observed + 1.5));
        beatSec = Math.min(
          MAX_BEAT_SEC,
          Math.max(MIN_BEAT_SEC, beatSec * ratio ** gain),
        );
        observed += 1;
      }
    }
    const entered: Hypothesis = {
      segment,
      cost,
      entered: time,
      clock: offset,
      played: 0,
      offset,
      beatSec,
      observed,
      misfit: from.misfit,
      path: path ?? ++this.paths,
    };
    if (inside >= PER_SEGMENT && worst) {
      if (worst === this.shown) {
        this.shown = entered;
      }
      hypotheses[hypotheses.indexOf(worst)] = entered;
    } else {
      hypotheses.push(entered);
    }
  }

  private prune() {
    let best = Infinity;
    for (const h of this.hypotheses) {
      best = Math.min(best, h.cost);
    }
    this.hypotheses = this.hypotheses.filter(
      (h) => h.cost - best < BEAM || h === this.shown,
    );
    for (const h of this.hypotheses) {
      h.cost -= best;
    }
  }

  private choose(
    dt: number,
    { weight, clarity }: { weight: number; clarity: number },
  ) {
    let best = this.hypotheses[0];
    let bestNear: Hypothesis | null = null;
    for (const h of this.hypotheses) {
      if (h.cost < best.cost) {
        best = h;
      }
      const ahead = h.segment - this.shown.segment;
      if (
        h.path === this.shown.path &&
        ahead >= 0 &&
        ahead <= 2 &&
        (!bestNear || h.cost < bestNear.cost)
      ) {
        bestNear = h;
      }
    }
    const near = bestNear ?? this.shown;
    const jump = best !== near && near.cost - best.cost > this.costs.showJump;
    this.shown = jump ? best : near;

    // The best explanation that puts the player somewhere else.
    let rival = 3;
    for (const h of this.hypotheses) {
      if (Math.abs(h.segment - this.shown.segment) > 1) {
        rival = Math.min(rival, h.cost - this.shown.cost);
      }
    }
    const sure = 1 / (1 + Math.exp(-(rival - 0.4) * 2.5));
    const fits = Math.max(0, 1 - 1.4 * this.shown.misfit);
    const target = sure * fits;
    this.confidence += (target - this.confidence) * Math.min(1, dt / 0.2);

    if (this.shown.misfit < 0.45 && clarity > 0.3) {
      this.matched += dt;
      this.misfits = Math.max(0, this.misfits - 4 * dt);
    } else if (clarity > 0.3) {
      this.misfits += weight;
    }
    if (!this.started && this.matched > START_SEC) {
      this.started = true;
      for (const h of this.hypotheses) {
        h.played = this.lastTime - Math.max(h.entered, this.onsets.last);
        h.clock += h.played / h.beatSec;
      }
    }
  }

  private eventAt(h: Hypothesis): number {
    const segment = this.segments[h.segment];
    const next = this.segments[h.segment + 1]?.first ?? this.events.length;
    const beat = segment.beat + h.clock + 1e-6;
    let index = segment.first;
    while (index + 1 < next && this.events[index + 1].beat <= beat) {
      index += 1;
    }
    return index;
  }

  private state(
    frame: FollowFrame,
    chord: string | null,
    holding = true,
  ): FollowState {
    const heard = { chord, pitches: this.playing ? soundingNotes(frame) : [] };
    if (this.segments.length === 0) {
      return { eventId: -1, beat: 0, confidence: 0, status: "waiting", heard };
    }
    const segment = this.segments[this.shown.segment];
    const event = this.events[this.eventAt(this.shown)];
    let status: FollowStatus = "following";
    if (frame.time - this.silentSince > SILENT_SEC) {
      status = "silent";
    } else if (!this.started || holding) {
      status = "waiting";
    } else if (this.misfits > this.costs.lost) {
      status = "lost";
    }
    return {
      eventId: event.id,
      beat: segment.beat + Math.min(this.shown.clock, segment.beats - 0.01),
      confidence: this.started ? this.confidence : 0,
      status,
      heard,
    };
  }
}

function isHiss({ pitches }: FollowFrame): boolean {
  let sounding = 0;
  for (const strength of pitches) {
    if (strength > HISS_STRENGTH) {
      sounding += 1;
    }
  }
  return sounding > HISS_PITCHES;
}

/** Strong pitches that are not overtones of a lower one, for the player to look at. */
function soundingNotes({ pitches }: FollowFrame): number[] {
  const notes: number[] = [];
  pitches.forEach((strength, i) => {
    const midi = i + LOWEST_MIDI;
    if (
      strength > NOTE_STRENGTH &&
      !notes.some((note) => OVERTONES.includes(midi - note))
    ) {
      notes.push(midi);
    }
  });
  return notes.slice(0, 6);
}
