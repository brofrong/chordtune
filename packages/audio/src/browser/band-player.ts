import { arrange, type ArrangedTrack, type Arrangement } from "../band/arrange";
import { type BandClock, clicks } from "../band/clock";
import { MIX, volumeGain } from "../band/mix";
import { perform } from "../band/perform";
import { rigOf, type SoundId } from "../band/sounds";
import type { Instrument } from "../band/tone";
import { songSecAt, stretches, type Transport } from "../band/transport";
import { type BandSong, STEM_PREFIX } from "../band/types";
import { getAudioContext } from "./audio-context";
import { createClickTrack } from "./band-click";
import { type BandMixer, createBandMixer, type MixerTrack } from "./band-mixer";
import { measureRigBudget } from "./band-rig-budget";
import { loadInstruments } from "./band-sounds";
import { createStemDeck, type StemDeck } from "./band-stems";

const TICK_MS = 50;
const LOOKAHEAD_SEC = 0.25;
/** A hidden tab runs its timers once a second at best. */
const HIDDEN_LOOKAHEAD_SEC = 3;
const START_DELAY_SEC = 0.06;
const SEEK_DELAY_SEC = 0.02;
const FADE_SEC = 0.03;
/**
 * The sound card works ahead of `currentTime` by up to its buffer: a note due this soon may
 * already sound, so changes on the fly leave it alone.
 */
const MIN_GUARD_SEC = 0.02;
const MAX_GUARD_SEC = 0.2;
/** Notes this close to the start are ready before the clock runs, so they are not late. */
const READY_SEC = 0.6;
/** Later ones are rendered this far ahead, one track at a time. */
const PREPARE_AHEAD_SEC = 4;
/** A held note is picked up in the middle if at least this much of it is left. */
const PICK_UP_SEC = 0.12;
/** After the last bar, for the last chord to die away; echoes and cymbals after a pause. */
const TAIL_SEC = 2.5;
/** A leader this far from the clock takes the clock with it. */
const STEM_DRIFT_SEC = 0.02;
/** The clock stands until the stems are ready. */
const WAITING = Number.MAX_SAFE_INTEGER;
const EPSILON = 1e-6;
const MIN_SPEED = 0.25;
const MAX_SPEED = 2;

export type BandSource = "band" | "stems";
export type BandLoop = { from: number; to: number };

export type BandTrack = {
  /** The part's id, `chords` or `stem:<name>`. */
  id: string;
  /** The part's name, empty for `chords`, the stem's own name for stems. */
  name: string;
  muted: boolean;
  solo: boolean;
  volume: number;
  /** What it sounds through; an overdriven part has one even when none is written. */
  preset: string | null;
};

/** A new object after every change, so it can be compared by reference. */
export type BandState = {
  playing: boolean;
  /** It stopped by itself: the system took the sound away or the stems did not load. */
  interrupted: boolean;
  /** Sounds or stems are on their way. */
  loading: boolean;
  /** Where playback was at the last change of state; `position()` is for every frame. */
  bar: number;
  durationBars: number;
  source: BandSource;
  /** Stems can be played: they were given with the bars of the recording. */
  hasStems: boolean;
  speed: number;
  loop: BandLoop | null;
  metronome: boolean;
  countIn: number;
  tracks: readonly BandTrack[];
};

export type TrackSettings = Partial<
  Pick<BandTrack, "muted" | "solo" | "volume" | "preset">
>;

/** Positions are bars of the song, fractional, repeats unrolled. */
export type BandPlayer = {
  /** Settings of the tracks start anew with every song. */
  load(song: BandSong): Promise<void>;
  /** Must be called from a tap or a click, or the browser keeps the sound off. */
  play(fromBar?: number): Promise<void>;
  pause(): void;
  seek(bar: number): void;
  readonly state: BandState;
  subscribe(listener: () => void): () => void;
  /**
   * What is heard now. `sec` is at normal speed: of the song's own time for the band, of the
   * recording for stems. During a count-in it waits at the first bar and `countIn` holds the
   * seconds left.
   */
  position(): { bar: number; sec: number; countIn: number };
  setSpeed(speed: number): void;
  setLoop(loop: BandLoop | null): void;
  setMetronome(on: boolean): void;
  setCountIn(bars: number): void;
  setTrack(id: string, settings: TrackSettings): void;
  setSource(source: BandSource): void;
  dispose(): void;
};

type Track = BandTrack & {
  notes: ArrangedTrack["notes"];
  /** Null for stems. */
  arranged: ArrangedTrack | null;
  channel: MixerTrack | null;
  /** Up to where, on the clock of the sound card, its notes are planned. */
  until: number;
  /** The first note not yet rendered ahead. */
  prepared: number;
  /** What stands in for its amp now: the engine is dear, `lite` is not. */
  rig: "engine" | "lite" | null;
};

type Loaded = Omit<Arrangement, "tracks"> & {
  song: BandSong;
  tracks: Track[];
  instruments: Map<SoundId, Instrument>;
};

const IDLE: BandState = {
  playing: false,
  interrupted: false,
  loading: false,
  bar: 0,
  durationBars: 0,
  source: "band",
  hasStems: false,
  speed: 1,
  loop: null,
  metronome: false,
  countIn: 0,
  tracks: [],
};

/** `openAudio` gives the context to play in; the page's own by default. */
export function createBandPlayer(openAudio = getAudioContext): BandPlayer {
  let state = IDLE;
  const listeners = new Set<() => void>();
  let loaded: Loaded | null = null;
  let loading: Promise<void> = Promise.resolve();
  let context: AudioContext | null = null;
  let mixer: BandMixer | null = null;
  let click: ReturnType<typeof createClickTrack> | null = null;
  let deck: StemDeck | null = null;
  let transport: Transport | null = null;
  /** What is still heard until `transport` begins, after a change of speed or loop. */
  let before: Transport | null = null;
  /** The first note after a count-in, on the clock of the sound card. */
  let countedIn = 0;
  let clickedUntil = 0;
  let timer: ReturnType<typeof setInterval> | undefined;
  let quiet: ReturnType<typeof setTimeout> | undefined;
  /** Grows with everything that makes an answer still on its way outdated. */
  let request = 0;
  let loads = 0;
  /** How many amp engines this device can run at once. */
  let rigBudget = 1;

  const emit = (change: Partial<BandState>) => {
    state = { ...state, ...change };
    for (const listener of listeners) {
      listener();
    }
  };
  const emitTracks = () =>
    emit({
      tracks: (loaded?.tracks ?? []).map(
        ({ id, name, muted, solo, volume, preset }) => ({
          id,
          name,
          muted,
          solo,
          volume,
          preset,
        }),
      ),
    });

  const clock = (): BandClock | null =>
    loaded &&
    (state.source === "stems" && loaded.recording
      ? loaded.recording
      : loaded.time.clock);

  /** What the ear gets now: the sound card is a little behind the context. */
  const heardAt = () =>
    (context?.currentTime ?? 0) - Math.min(0.3, context?.outputLatency || 0);

  /** The soonest moment at which nothing can sound yet. */
  const soon = () =>
    (context?.currentTime ?? 0) +
    Math.min(
      MAX_GUARD_SEC,
      Math.max(MIN_GUARD_SEC, context?.outputLatency || 0),
    );

  const here = (): number => {
    const time = clock();
    if (!time || !transport) {
      return state.bar;
    }
    const at = heardAt();
    const heard = before && at < transport.at ? before : transport;
    const bar = time.barAtSec(songSecAt(heard, at));
    return Math.min(time.durationBars, Math.max(0, bar));
  };

  const audible = (track: Track) => {
    if (!loaded) {
      return false;
    }
    const isStem = !track.arranged;
    if (isStem !== (state.source === "stems")) {
      return false;
    }
    const soloed = loaded.tracks.some(
      (other) => other.solo && !other.arranged === isStem,
    );
    return soloed ? track.solo : !track.muted;
  };

  const loopSec = (time: BandClock): Transport["loop"] =>
    state.loop && {
      from: time.secAtBar(state.loop.from),
      to: time.secAtBar(state.loop.to),
    };

  /** Builds what the song needs in the audio graph, once there is a context. */
  const build = (audio: AudioContext) => {
    if (!loaded) {
      return;
    }
    context = audio;
    mixer ??= createBandMixer(audio);
    click ??= createClickTrack(audio, mixer.input);
    click.setAudible(state.metronome);
    for (const track of loaded.tracks) {
      const { arranged } = track;
      const instrument = arranged && loaded.instruments.get(arranged.sound);
      if (!arranged || !instrument || track.channel) {
        continue;
      }
      track.channel = mixer.addTrack({
        instrument,
        pan: arranged.pan,
        ...MIX[arranged.sound],
        trim: MIX[arranged.sound].trim * arranged.level,
      });
      track.channel.setGain(0);
    }
    if (state.source === "stems" && loaded.song.stems && !deck) {
      deck = createStemDeck(audio, mixer.input, loaded.song.stems);
    }
  };

  /** Mutes, volumes and rigs as they are set. Rigs of silent tracks do not exist. */
  const applyTracks = async () => {
    const rigs: Promise<void>[] = [];
    const tracks = loaded?.tracks ?? [];
    for (const track of tracks) {
      if (!audible(track) || track.preset === null) {
        track.rig = null;
      }
    }
    for (const track of tracks) {
      const on = audible(track);
      const gain = on ? volumeGain(track.volume) : 0;
      if (track.arranged) {
        track.channel?.setGain(gain);
        if (track.channel) {
          if (on && track.preset !== null) {
            const engines = tracks.filter(({ rig }) => rig === "engine");
            track.rig ??= engines.length < rigBudget ? "engine" : "lite";
          }
          rigs.push(
            track.channel.setRig(
              on && loaded ? rigOf(loaded.song, track.preset) : null,
              track.rig === "lite",
            ),
          );
        }
      } else {
        deck?.setGain(track.name, gain);
      }
    }
    await Promise.all(rigs);
  };

  const tick = () => {
    if (!context || !transport || !mixer || !loaded) {
      return;
    }
    const time = clock();
    if (!time) {
      return;
    }
    const now = context.currentTime;
    if (state.source === "stems") {
      followStems(now);
    }
    const ahead = document.hidden ? HIDDEN_LOOKAHEAD_SEC : LOOKAHEAD_SEC;
    const until = now + ahead;
    if (state.source === "band") {
      for (const track of loaded.tracks) {
        if (track.channel && audible(track)) {
          plan(track, track.channel, Math.max(track.until, now), until);
          track.until = until;
        }
      }
    }
    for (const { at, from, to } of stretches(
      transport,
      Math.max(clickedUntil, now),
      until,
    )) {
      for (const { time: sec, accent } of clicks(
        loaded.time,
        time,
        Math.max(0, time.barAtSec(from)),
        Math.min(time.durationBars, time.barAtSec(to)),
      )) {
        click?.play(at + Math.max(0, sec - from) / transport.speed, accent);
      }
    }
    clickedUntil = until;
    prepareNext(songSecAt(transport, now));

    const sec = songSecAt(transport, now);
    if (!transport.loop || sec >= transport.loop.to) {
      if (sec >= time.durationSec) {
        finish();
      }
    }
  };

  const plan = (
    { notes }: Track,
    channel: MixerTrack,
    from: number,
    until: number,
  ) => {
    if (!transport) {
      return;
    }
    const { speed } = transport;
    for (const stretch of stretches(transport, from, until)) {
      const jump = transport.loop?.to ?? Infinity;
      const stop = stretch.from < jump ? jump : Infinity;
      for (
        let i = firstFrom(notes, stretch.from - EPSILON);
        i < notes.length && notes[i].time < stretch.to - EPSILON;
        i++
      ) {
        const note = notes[i];
        const when = stretch.at + Math.max(0, note.time - stretch.from) / speed;
        channel.play(note, i, {
          when,
          end: when + (Math.min(note.end, stop) - note.time) / speed,
          speed,
        });
      }
    }
  };

  /** Held notes that began before `sec` go on from there. */
  const pickUp = (track: Track, at: number, sec: number) => {
    if (!loaded || !transport || !track.arranged || !track.channel) {
      return;
    }
    if (!loaded.instruments.get(track.arranged.sound)?.sustained) {
      return;
    }
    const { speed, loop } = transport;
    const stop = loop && sec < loop.to ? loop.to : Infinity;
    for (let i = firstFrom(track.notes, sec - EPSILON) - 1; i >= 0; i--) {
      const note = track.notes[i];
      if (sec - note.time > 20) {
        break;
      }
      const left = Math.min(note.end, stop) - sec;
      if (left > PICK_UP_SEC) {
        track.channel.play(note, i, {
          when: at,
          end: at + left / speed,
          speed,
        });
      }
    }
  };

  const prepareNext = (sec: number) => {
    for (const track of loaded?.tracks ?? []) {
      if (!track.channel || !audible(track)) {
        continue;
      }
      track.prepared = Math.max(track.prepared, firstFrom(track.notes, sec));
      while (
        track.prepared < track.notes.length &&
        track.notes[track.prepared].time < sec + PREPARE_AHEAD_SEC
      ) {
        const index = track.prepared++;
        if (track.channel.prepare(track.notes[index], index)) {
          return;
        }
      }
    }
  };

  const prepareStart = (sec: number) => {
    for (const track of loaded?.tracks ?? []) {
      track.prepared = firstFrom(track.notes, sec);
      if (!track.channel || !audible(track)) {
        continue;
      }
      while (
        track.prepared < track.notes.length &&
        track.notes[track.prepared].time < sec + READY_SEC
      ) {
        const index = track.prepared++;
        track.channel.prepare(track.notes[index], index);
      }
    }
  };

  /** Sets the clock going from `sec` at the moment `at`; what was planned after it is gone. */
  const run = (at: number, sec: number) => {
    const time = clock();
    if (!time) {
      return;
    }
    transport = { at, sec, speed: state.speed, loop: loopSec(time) };
    before = null;
    clickedUntil = at;
    click?.cancelAfter(at);
    for (const track of loaded?.tracks ?? []) {
      track.until = at;
    }
  };

  const silence = (at: number, fadeSec: number) => {
    for (const { channel } of loaded?.tracks ?? []) {
      channel?.cut(at, fadeSec);
    }
  };

  /** The leader's time is the truth: a stalled stem holds the song with it. */
  const followStems = (now: number) => {
    if (!deck || !transport) {
      return;
    }
    const sec = deck.sync();
    if (sec === null) {
      return;
    }
    if (transport.loop && sec >= transport.loop.to - 0.01) {
      if (transport.sec < transport.loop.to) {
        restartStems(transport.loop.from);
        return;
      }
    }
    const drift = sec - songSecAt(transport, now);
    if (Math.abs(drift) > STEM_DRIFT_SEC) {
      run(now, sec);
    }
  };

  const startStems = async (sec: number) => {
    if (!deck || !context) {
      return;
    }
    const mine = request;
    // The clock stands still until the stems sound.
    run(WAITING, sec);
    await deck.start(Math.max(0, sec), state.speed);
    if (mine === request && transport) {
      run(context.currentTime, deck.sync() ?? sec);
    }
  };

  const restartStems = (sec: number) => {
    const mine = request;
    startStems(sec).catch(() => {
      if (mine === request) {
        breakOff();
      }
    });
  };

  const finish = () => {
    stopClock();
    deck?.pause();
    emit({ playing: false, bar: state.durationBars });
    rest();
  };

  const stopClock = () => {
    request++;
    clearInterval(timer);
    timer = undefined;
    transport = null;
    document.removeEventListener("visibilitychange", tick);
    context?.removeEventListener("statechange", interrupted);
  };

  /** Lets the sound out and then takes the band off the speakers. */
  const rest = () => {
    clearTimeout(quiet);
    quiet = setTimeout(() => {
      // A cymbal still ringing would go on from here at the next start.
      silence(context?.currentTime ?? 0, FADE_SEC);
      quiet = setTimeout(() => mixer?.setConnected(false), FADE_SEC * 2 * 1000);
    }, TAIL_SEC * 1000);
  };

  /** iOS takes the sound away for a call or in the background: be paused, not stuck. */
  const interrupted = () => {
    if (context && context.state !== "running" && state.playing) {
      breakOff();
    }
  };

  const breakOff = () => {
    pause();
    emit({ interrupted: true });
  };

  const pause = () => {
    const bar = here();
    const was = state.playing;
    stopClock();
    if (!was) {
      return;
    }
    deck?.pause();
    if (context && mixer) {
      const now = context.currentTime;
      silence(now, FADE_SEC);
      click?.cancelAfter(now);
      mixer.fade(0, now, FADE_SEC * 2);
    }
    emit({ playing: false, bar });
    rest();
  };

  /** Moves the clock while playing, or the place to start from. */
  const seekSec = (bar: number) => {
    const time = clock();
    if (!time) {
      return;
    }
    if (!transport || !context) {
      emit({ bar });
      return;
    }
    request++;
    countedIn = 0;
    const at = context.currentTime + SEEK_DELAY_SEC;
    const sec = time.secAtBar(bar);
    silence(context.currentTime, FADE_SEC);
    if (state.source === "stems") {
      restartStems(sec);
    } else {
      prepareStart(sec);
      run(Math.max(at, context.currentTime + 0.005), sec);
      for (const track of loaded?.tracks ?? []) {
        if (audible(track)) {
          pickUp(track, at, sec);
        }
      }
      tick();
    }
    emit({ bar });
  };

  const clampBar = (bar: number) =>
    Math.min(state.durationBars, Math.max(0, Number.isFinite(bar) ? bar : 0));

  const unload = () => {
    pause();
    for (const { channel } of loaded?.tracks ?? []) {
      channel?.dispose();
    }
    deck?.dispose();
    deck = null;
    loaded = null;
  };

  return {
    load(song) {
      const mine = ++loads;
      unload();
      const arrangement = arrange(song);
      const stems =
        song.stems && arrangement.recording ? Object.keys(song.stems) : [];
      const instruments = new Map<SoundId, Instrument>();
      loaded = {
        ...arrangement,
        song,
        instruments,
        tracks: [
          ...arrangement.tracks.map((arranged): Track => ({
            id: arranged.id,
            name: arranged.name,
            muted: arranged.muted,
            solo: false,
            volume: arranged.volume,
            preset: arranged.preset,
            notes: perform(arranged.notes, arranged.sound),
            arranged,
            channel: null,
            until: 0,
            prepared: 0,
            rig: null,
          })),
          ...stems.map((name): Track => ({
            id: STEM_PREFIX + name,
            name,
            muted: false,
            solo: false,
            volume: 1,
            preset: null,
            notes: [],
            arranged: null,
            channel: null,
            until: 0,
            prepared: 0,
            rig: null,
          })),
        ],
      };
      state = {
        ...state,
        loading: true,
        bar: 0,
        durationBars: arrangement.time.clock.durationBars,
        source: stems.length ? state.source : "band",
        hasStems: stems.length > 0,
        loop: null,
      };
      emitTracks();
      const amps = arrangement.tracks.filter(({ preset }) => preset !== null);
      loading = Promise.all([
        loadInstruments(new Set(arrangement.tracks.map(({ sound }) => sound))),
        amps.length > 1 ? measureRigBudget() : rigBudget,
      ]).then(([found, budget]) => {
        if (mine !== loads) {
          return;
        }
        rigBudget = budget;
        for (const [sound, instrument] of found) {
          instruments.set(sound, instrument);
        }
        emit({ loading: false });
      });
      return loading;
    },

    async play(fromBar) {
      // First of all, while the tap still counts as one.
      const audio = openAudio();
      if (!state.playing) {
        // A seek while the sounds are on their way moves it.
        emit({ bar: clampBar(fromBar ?? state.bar), interrupted: false });
      }
      const mine = ++request;
      const ready = await audio;
      await loading;
      if (mine !== request || !ready || !loaded) {
        return;
      }
      const time = clock();
      if (!time) {
        return;
      }
      if (state.playing) {
        if (fromBar !== undefined) {
          seekSec(clampBar(fromBar));
        }
        return;
      }
      clearTimeout(quiet);
      build(ready);
      await applyTracks();
      if (mine !== request || !mixer) {
        return;
      }
      let { bar } = state;
      if (bar >= state.durationBars - 1e-3) {
        bar = state.loop?.from ?? 0;
      }
      const sec = time.secAtBar(bar);
      if (state.source === "band") {
        prepareStart(sec);
      }
      for (const { channel } of loaded.tracks) {
        channel?.resetTail();
      }
      mixer.setConnected(true);
      mixer.fade(1, ready.currentTime, 0.01);

      let at = ready.currentTime + START_DELAY_SEC;
      countedIn = 0;
      if (state.countIn > 0) {
        const first = Math.floor(bar + EPSILON);
        const barSec =
          (time.secAtBar(first + 1) - time.secAtBar(first)) / state.speed;
        const bars = clicks(loaded.time, time, first, first + 1);
        for (let i = 0; i < state.countIn; i++) {
          for (const { time: beat, accent } of bars) {
            click?.count(
              at + i * barSec + (beat - time.secAtBar(first)) / state.speed,
              accent,
            );
          }
        }
        at += state.countIn * barSec;
        countedIn = at;
      }
      emit({ playing: true, bar });
      run(at, sec);
      // Before the stems are there: a seek meanwhile takes over from here.
      document.addEventListener("visibilitychange", tick);
      ready.addEventListener("statechange", interrupted);
      clearInterval(timer);
      timer = setInterval(tick, TICK_MS);
      if (state.source === "stems") {
        const wait = (at - ready.currentTime) * 1000;
        if (state.countIn > 0) {
          await new Promise((resolve) => setTimeout(resolve, wait));
        }
        if (mine !== request) {
          return;
        }
        try {
          await startStems(sec);
        } catch (error) {
          if (mine === request) {
            pause();
          }
          throw error;
        }
        if (mine !== request) {
          return;
        }
      } else {
        for (const track of loaded.tracks) {
          if (audible(track)) {
            pickUp(track, at, sec);
          }
        }
      }
      tick();
    },

    pause,

    seek(bar) {
      seekSec(clampBar(bar));
    },

    get state() {
      return state;
    },

    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    position() {
      const time = clock();
      const bar = here();
      return {
        bar,
        sec: time?.secAtBar(bar) ?? 0,
        countIn: transport ? Math.max(0, countedIn - heardAt()) : 0,
      };
    },

    setSpeed(value) {
      const speed = Math.min(MAX_SPEED, Math.max(MIN_SPEED, value || 1));
      if (speed === state.speed) {
        return;
      }
      emit({ speed });
      deck?.setSpeed(speed);
      replan();
    },

    setLoop(loop) {
      const next = loop && {
        from: clampBar(Math.min(loop.from, loop.to)),
        to: clampBar(Math.max(loop.from, loop.to)),
      };
      const valid = next && next.to - next.from > 1e-3 ? next : null;
      const bar = here();
      emit({ loop: valid });
      const outside = valid && (bar < valid.from || bar >= valid.to);
      if (outside) {
        seekSec(valid.from);
      } else {
        replan();
      }
    },

    setMetronome(on) {
      emit({ metronome: on });
      click?.setAudible(on);
    },

    setCountIn(bars) {
      emit({ countIn: Math.min(8, Math.max(0, Math.round(bars) || 0)) });
    },

    setTrack(id, settings) {
      const track = loaded?.tracks.find((other) => other.id === id);
      if (!track) {
        return;
      }
      const audibleBefore = new Map(
        loaded?.tracks.map((other) => [other, audible(other)]),
      );
      Object.assign(track, settings);
      track.volume = Math.min(1, Math.max(0, track.volume));
      const at = Math.max(soon(), transport?.at ?? 0);
      for (const [other, was] of audibleBefore) {
        const is = audible(other);
        if (was && !is) {
          other.channel?.cancelAfter(at);
        } else if (!was && is && transport && other.channel) {
          other.until = at;
          other.channel.cancelAfter(at);
          pickUp(other, at, songSecAt(transport, at));
        }
      }
      void applyTracks();
      emitTracks();
    },

    setSource(source) {
      if (source === state.source || (source === "stems" && !state.hasStems)) {
        return;
      }
      const bar = here();
      const { playing } = state;
      pause();
      emit({ source, bar });
      if (playing) {
        void this.play(bar);
      }
    },

    dispose() {
      loads++;
      unload();
      clearTimeout(quiet);
      mixer?.dispose();
      mixer = null;
      listeners.clear();
    },
  };

  /** Plans anew after a change of speed or loop, leaving what already sounds alone. */
  function replan() {
    if (!transport || transport.at === WAITING) {
      return;
    }
    const old = transport;
    // Stems follow at once, and the clock follows them.
    const at = Math.max(
      old.at,
      state.source === "stems" ? (context?.currentTime ?? 0) : soon(),
    );
    for (const { channel } of loaded?.tracks ?? []) {
      channel?.cancelAfter(at);
    }
    run(at, songSecAt(old, at));
    before = old;
    tick();
  }
}

/** Index of the first note at or after `sec`. */
function firstFrom(notes: readonly { time: number }[], sec: number): number {
  let low = 0;
  let high = notes.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (notes[middle].time < sec) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }
  return low;
}
