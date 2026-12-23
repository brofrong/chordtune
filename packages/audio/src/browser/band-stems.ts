/** Followers this far from the leader, seconds, are nudged; further than `JUMP_SEC` they jump. */
const CLOSE_SEC = 0.004;
const JUMP_SEC = 0.12;
/** How much faster or slower a follower may play to catch up. */
const MAX_NUDGE = 0.03;
const NUDGE_SEC = 0.8;
const READY_TIMEOUT_MS = 8000;

export type StemDeck = {
  readonly names: readonly string[];
  /** Seeks everything and starts it together. Resolves with it sounding. */
  start(sec: number, speed: number): Promise<void>;
  pause(): void;
  setSpeed(speed: number): void;
  setGain(name: string, gain: number): void;
  /** Pulls the stems together; what the leader is playing now, or null while it is not. */
  sync(): number | null;
  dispose(): void;
};

/**
 * Stems as media elements: they stream, so a five-minute song in five stems does not take half a
 * gigabyte, and the browser stretches them without changing the pitch.
 */
export function createStemDeck(
  context: AudioContext,
  destination: AudioNode,
  stems: Readonly<Record<string, string | Blob>>,
): StemDeck {
  const urls: string[] = [];
  const decks = Object.entries(stems).map(([name, source]) => {
    const element = new Audio();
    element.crossOrigin = "anonymous";
    element.preload = "auto";
    element.preservesPitch = true;
    if (typeof source === "string") {
      element.src = source;
    } else {
      const url = URL.createObjectURL(source);
      urls.push(url);
      element.src = url;
    }
    const gain = context.createGain();
    const node = context.createMediaElementSource(element);
    node.connect(gain);
    gain.connect(destination);
    return { name, element, gain, node };
  });
  let speed = 1;
  let playing = false;
  let request = 0;

  return {
    names: decks.map(({ name }) => name),
    async start(sec, rate) {
      const mine = ++request;
      speed = rate;
      await Promise.all(
        decks.map(async ({ element }) => {
          element.pause();
          element.playbackRate = speed;
          await seek(element, sec);
        }),
      );
      if (mine !== request) {
        return;
      }
      await Promise.all(decks.map(({ element }) => element.play()));
      if (mine === request) {
        playing = true;
      }
    },
    pause() {
      request++;
      playing = false;
      for (const { element } of decks) {
        element.pause();
      }
    },
    setSpeed(rate) {
      speed = rate;
      for (const { element } of decks) {
        element.playbackRate = rate;
      }
    },
    setGain(name, value) {
      decks
        .find((deck) => deck.name === name)
        ?.gain.gain.setTargetAtTime(value, context.currentTime, 0.012);
    },
    sync() {
      const leader = decks[0]?.element;
      if (!leader || !playing || leader.paused || leader.readyState < 3) {
        return null;
      }
      const at = leader.currentTime;
      for (const { element } of decks.slice(1)) {
        const behind = at - element.currentTime;
        if (Math.abs(behind) > JUMP_SEC && !element.seeking) {
          element.currentTime = at;
          element.playbackRate = speed;
        } else {
          const nudge =
            Math.abs(behind) < CLOSE_SEC
              ? 0
              : Math.max(-MAX_NUDGE, Math.min(MAX_NUDGE, behind / NUDGE_SEC));
          const wanted = speed * (1 + nudge);
          if (element.playbackRate !== wanted) {
            element.playbackRate = wanted;
          }
        }
      }
      return at;
    },
    dispose() {
      this.pause();
      for (const { element, gain, node } of decks) {
        element.removeAttribute("src");
        element.load();
        node.disconnect();
        gain.disconnect();
      }
      for (const url of urls) {
        URL.revokeObjectURL(url);
      }
    },
  };
}

/** Resolves when the element can sound from `sec`, or gives up waiting for a slow network. */
function seek(element: HTMLAudioElement, sec: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const done = () => {
      clearTimeout(timer);
      element.removeEventListener("canplay", check);
      element.removeEventListener("seeked", check);
      element.removeEventListener("loadedmetadata", move);
      element.removeEventListener("error", fail);
    };
    const check = () => {
      if (element.readyState >= 3 && !element.seeking) {
        done();
        resolve();
      }
    };
    const fail = () => {
      done();
      reject(new Error(element.error?.message ?? "stem failed to load"));
    };
    const move = () => {
      element.currentTime = sec;
      check();
    };
    const timer = setTimeout(() => {
      done();
      resolve();
    }, READY_TIMEOUT_MS);
    element.addEventListener("canplay", check);
    element.addEventListener("seeked", check);
    element.addEventListener("error", fail);
    if (element.error) {
      fail();
    } else if (element.readyState >= 1) {
      move();
    } else {
      element.addEventListener("loadedmetadata", move);
    }
  });
}
