import {
  type BandSong,
  barAtSec,
  CHORDS_TRACK,
  secAtBar,
} from "@chordtune/audio";
import {
  type BandPlayer,
  createBandPlayer,
  getAudioContext,
  type TrackSettings,
} from "@chordtune/audio/browser";
import type { SongPart } from "@chordtune/chord-sheet";

import { followPlayer, type Heard, type MicFollower } from "./mic";
import { Mix, stemOf } from "./mix";
import { openVideo, type Video } from "./youtube";

/** Where the time of the song comes from. */
export type Source = "band" | "stems" | "video" | "mic";

export type PlayerState = {
  source: Source;
  playing: boolean;
  loading: boolean;
  /** Whole bar being played; changes once a bar, so a component may render on it. */
  bar: number;
  speed: number;
  loop: { from: number; to: number } | null;
  metronome: boolean;
  countIn: boolean;
  tracks: Record<string, TrackSettings>;
  /** The part the listener plays: silent in the band and in the original's tracks. */
  own: string | null;
  heard: Heard | null;
  /** Grows every time the song is played to its end. */
  finished: number;
  /** Grows every time the original's tracks fail to load and the band steps in. */
  stemsLost: number;
};

const IDLE: PlayerState = {
  source: "band",
  playing: false,
  loading: false,
  bar: 0,
  speed: 1,
  loop: null,
  metronome: false,
  countIn: false,
  tracks: {},
  own: null,
  heard: null,
  finished: 0,
  stemsLost: 0,
};

/** At least this share of the song has to sound for its end to count as played. */
const PLAYED_SHARE = 0.5;

/**
 * One place in the song for the whole screen, whoever moves it: the band, the original recording
 * or the player's own guitar. The state changes rarely and drives React; `onFrame` runs every
 * frame while the song moves and drives the pointer and the scroll without React.
 */
export class SongPlayer {
  private state = IDLE;
  private readonly listeners = new Set<() => void>();
  private readonly frames = new Set<(bar: number) => void>();
  private band: BandPlayer | null = null;
  private video: Video | null = null;
  private mic: MicFollower | null = null;
  /** A guitar that is already open: the song follows it instead of the microphone. */
  private guitar: AudioNode | null = null;
  private readonly mix = new Mix((id, settings) =>
    this.band?.setTrack(id, settings),
  );
  private song: BandSong | null = null;
  private part: SongPart | null = null;
  private place = 0;
  private bars = 0;
  private heardBars = 0;
  private frame = 0;
  private turn = 0;
  /** Where the video goes; the element that shows it sets it. */
  private videoBox: HTMLElement | null = null;
  /** The video on its way, so a second tap does not open another. */
  private opening: Promise<Video | null> | null = null;

  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  readonly getState = () => this.state;
  static readonly initial = () => IDLE;

  private set(patch: Partial<PlayerState>) {
    const changed = Object.entries(patch).some(
      ([key, value]) => this.state[key as keyof PlayerState] !== value,
    );
    if (changed) {
      this.state = { ...this.state, ...patch };
      for (const listener of this.listeners) {
        listener();
      }
    }
  }

  readonly onFrame = (listener: (bar: number) => void) => {
    this.frames.add(listener);
    listener(this.place);
    return () => {
      this.frames.delete(listener);
    };
  };

  readonly position = () => this.place;

  private moveTo(bar: number) {
    this.place = Math.min(this.bars, Math.max(0, bar));
    // The end of the song still belongs to its last bar.
    this.set({
      bar: Math.max(
        0,
        Math.min(Math.ceil(this.bars) - 1, Math.floor(this.place + 1e-6)),
      ),
    });
    for (const listener of this.frames) {
      listener(this.place);
    }
  }

  private run() {
    cancelAnimationFrame(this.frame);
    const tick = () => {
      if (!this.state.playing) {
        return;
      }
      const before = this.place;
      const bar = this.read();
      this.heardBars += Math.min(0.2, Math.max(0, bar - before));
      this.moveTo(bar);
      const { loop, source } = this.state;
      if (source === "video" && loop && bar >= loop.to) {
        this.seek(loop.from);
      } else if (!loop && this.bars > 0 && bar >= this.end() - 1e-3) {
        this.finish();
        return;
      }
      this.frame = requestAnimationFrame(tick);
    };
    this.frame = requestAnimationFrame(tick);
  }

  private read(): number {
    if (this.state.source === "mic") {
      return this.mic?.position() ?? this.place;
    }
    if (this.state.source === "video") {
      return barAtSec(this.starts(), this.video?.now() ?? 0);
    }
    return this.band?.position().bar ?? this.place;
  }

  private starts(): readonly number[] {
    return this.song?.recording?.barStarts ?? [];
  }

  /** The band may play on after the last written bar. */
  private end(): number {
    return this.state.source === "band"
      ? Math.max(this.bars, this.band?.state.durationBars ?? 0)
      : this.bars;
  }

  private finish() {
    const enough = this.heardBars >= this.bars * PLAYED_SHARE;
    this.pause();
    this.heardBars = 0;
    if (enough) {
      this.set({ finished: this.state.finished + 1 });
    }
  }

  /** The song as it is shown now: another capo, a simpler version or an edit keep the place. */
  load(song: BandSong, bars: number, part: SongPart | null) {
    const same = this.song === song;
    const { playing, source } = this.state;
    this.song = song;
    this.part = part;
    this.bars = bars;
    this.place = Math.min(this.place, bars);
    this.setOwn(this.state.own);
    if (same || !this.band) {
      return;
    }
    if (playing && source !== "video") {
      this.pause();
    }
    const { turn } = this;
    void this.fill(this.band).then(() => {
      if (
        turn === this.turn &&
        playing &&
        (source === "band" || source === "stems")
      ) {
        void this.play();
      }
    });
  }

  /** Gives the band its song and what the listener has set: a new song starts it anew. */
  private async fill(band: BandPlayer) {
    if (!this.song) {
      return;
    }
    await band.load(this.song);
    this.mix.start(band.state.tracks);
    const { speed, loop, metronome, countIn, tracks } = this.state;
    band.setSpeed(speed);
    band.setLoop(loop);
    band.setMetronome(metronome);
    band.setCountIn(countIn ? 1 : 0);
    for (const [id, settings] of Object.entries(tracks)) {
      this.mixPart(id, settings);
    }
  }

  /** A part and the same instrument of the original are one line of the mixer. */
  private mixPart(id: string, { preset, ...rest }: TrackSettings) {
    this.mix.set(id, preset === undefined ? rest : { ...rest, preset });
    const stem =
      id === CHORDS_TRACK ? null : stemOf(this.song?.parts ?? [], id);
    if (stem) {
      this.mix.set(stem, rest);
    }
  }

  private async openBand(): Promise<BandPlayer | null> {
    if (!this.band && this.song) {
      const band = createBandPlayer();
      this.band = band;
      band.subscribe(() => {
        const { source, playing } = this.state;
        if ((source === "band" || source === "stems") && playing) {
          this.set({ loading: band.state.loading });
          if (band.state.interrupted) {
            this.pause();
          }
        }
      });
      await this.fill(band);
    }
    return this.band;
  }

  /** Must be called from a tap: the browser lets sound and the microphone start only then. */
  async play(from = this.place) {
    const turn = ++this.turn;
    const { source, loop } = this.state;
    let start = from >= this.bars - 1e-3 ? 0 : from;
    if (loop && (start < loop.from || start >= loop.to)) {
      start = loop.from;
    }
    this.moveTo(start);
    if (source === "mic") {
      return this.listen(true);
    }
    if (source === "video") {
      this.set({ loading: true });
      const video = await this.openRecording();
      if (turn !== this.turn) {
        return;
      }
      if (!video) {
        this.set({ loading: false });
        return;
      }
      video.setSpeed(this.state.speed);
      video.seek(secAtBar(this.starts(), this.place));
      video.play();
      return;
    }
    // Now, while the tap still counts as one: on iOS it does not outlive the wait for the sounds.
    void getAudioContext();
    this.set({ loading: true });
    const band = await this.openBand();
    if (turn !== this.turn || !band) {
      return;
    }
    // A seek may have come meanwhile.
    start = this.place;
    band.setSource(source === "stems" ? "stems" : "band");
    this.set({ playing: true });
    this.run();
    try {
      await band.play(start);
    } catch (error) {
      if (turn !== this.turn || !this.state.playing) {
        return;
      }
      this.pause();
      if (source !== "stems") {
        throw error;
      }
      // Separated instruments live on another server: without it the band goes on from here.
      this.set({ source: "band", stemsLost: this.state.stemsLost + 1 });
      const stopped = this.turn;
      await this.fill(band);
      if (stopped === this.turn) {
        await this.play(start);
      }
    }
  }

  setVideoBox(box: HTMLElement | null) {
    if (!box) {
      this.video?.dispose();
      this.video = null;
      this.opening = null;
    }
    this.videoBox = box;
  }

  private async openRecording(): Promise<Video | null> {
    const box = this.videoBox;
    const id = this.song?.recording?.youtubeId;
    if (this.video || !box || !id) {
      return this.video;
    }
    this.opening ??= openVideo(box, id, (state) => {
      if (this.state.source !== "video") {
        return;
      }
      const started = state.playing && !this.state.playing;
      this.set(state.loading ? { loading: true } : { ...state });
      if (started) {
        this.run();
      }
    }).then(
      (video) => {
        if (this.videoBox !== box) {
          video.dispose();
          return null;
        }
        this.video = video;
        this.opening = null;
        return video;
      },
      () => {
        if (this.videoBox === box) {
          this.opening = null;
          this.set({ loading: false, source: "band" });
        }
        return null;
      },
    );
    return this.opening;
  }

  pause() {
    this.turn++;
    cancelAnimationFrame(this.frame);
    this.band?.pause();
    this.video?.pause();
    this.mic?.stop();
    this.mic = null;
    this.set({ playing: false, loading: false, heard: null });
  }

  toggle() {
    if (this.state.playing || this.state.loading) {
      this.pause();
    } else {
      // A refused microphone leaves the band as the source; there is nothing else to do.
      this.play().catch(() => {});
    }
  }

  seek(bar: number) {
    const to = Math.min(this.bars, Math.max(0, bar));
    this.band?.seek(to);
    this.video?.seek(secAtBar(this.starts(), to));
    this.mic?.seek(to);
    this.moveTo(to);
  }

  /** The band goes silent and the song follows the guitar. Throws what the microphone throws. */
  async listen(on: boolean) {
    this.pause();
    if (!on) {
      this.set({ source: "band" });
      return;
    }
    if (!this.song) {
      return;
    }
    const turn = ++this.turn;
    this.set({ source: "mic", loading: true });
    try {
      const mic = await followPlayer(
        this.song,
        this.part,
        this.place,
        (heard) => this.set({ heard }),
        this.guitar,
      );
      if (turn !== this.turn) {
        mic.stop();
        return;
      }
      this.mic = mic;
      this.set({ playing: true, loading: false });
      this.run();
    } catch (error) {
      this.set({ source: "band", loading: false });
      throw error;
    }
  }

  setSource(source: Exclude<Source, "mic">) {
    if (source !== this.state.source) {
      this.pause();
      this.set({ source });
    }
  }

  setSpeed(speed: number) {
    this.set({ speed });
    this.band?.setSpeed(speed);
    this.video?.setSpeed(speed);
  }

  setLoop(loop: PlayerState["loop"]) {
    this.set({ loop });
    this.band?.setLoop(loop);
  }

  setMetronome(metronome: boolean) {
    this.set({ metronome });
    this.band?.setMetronome(metronome);
  }

  setCountIn(countIn: boolean) {
    this.set({ countIn });
    this.band?.setCountIn(countIn ? 1 : 0);
  }

  setTrack(id: string, patch: TrackSettings) {
    const { tracks } = this.state;
    this.set({ tracks: { ...tracks, [id]: { ...tracks[id], ...patch } } });
    if (this.band) {
      this.mixPart(id, patch);
    }
  }

  /** Takes a part out of the band while the listener plays it; `null` gives it back. */
  setOwn(id: string | null) {
    this.set({ own: id });
    const stem = id && stemOf(this.song?.parts ?? [], id);
    this.mix.silence(id ? [id, ...(stem ? [stem] : [])] : []);
  }

  /**
   * What the song follows from now on. A guitar plugged in while it follows the microphone takes
   * its place; one that is switched off stops the song.
   */
  setGuitar(guitar: AudioNode | null) {
    if (guitar === this.guitar) {
      return;
    }
    const followed =
      this.state.source === "mic" && (this.state.playing || this.state.loading);
    this.guitar = guitar;
    if (followed && guitar) {
      void this.listen(true).catch(() => {});
    } else if (followed) {
      this.pause();
    }
  }

  dispose() {
    this.pause();
    this.band?.dispose();
    this.band = null;
    this.video?.dispose();
    this.video = null;
  }
}
