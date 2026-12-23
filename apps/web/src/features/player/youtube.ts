/** The part of the YouTube IFrame API the player needs. */
type YouTubePlayer = {
  playVideo(): void;
  pauseVideo(): void;
  seekTo(seconds: number, allowSeekAhead: boolean): void;
  getCurrentTime(): number;
  setPlaybackRate(rate: number): void;
  destroy(): void;
};

type YouTubeApi = {
  Player: new (
    element: HTMLElement,
    options: {
      videoId: string;
      host?: string;
      width: string;
      height: string;
      playerVars: Record<string, string | number>;
      events: {
        onReady: () => void;
        onStateChange: (event: { data: number }) => void;
        onError: () => void;
      };
    },
  ) => YouTubePlayer;
};

declare global {
  interface Window {
    YT?: YouTubeApi;
    onYouTubeIframeAPIReady?: () => void;
  }
}

const PLAYING = 1;
const BUFFERING = 3;
const API_URL = "https://www.youtube.com/iframe_api";

let api: Promise<YouTubeApi> | null = null;

function loadApi(): Promise<YouTubeApi> {
  api ??= new Promise<YouTubeApi>((resolve, reject) => {
    if (window.YT?.Player) {
      resolve(window.YT);
      return;
    }
    const before = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      before?.();
      if (window.YT) {
        resolve(window.YT);
      }
    };
    const script = document.createElement("script");
    script.src = API_URL;
    script.onerror = () => {
      api = null;
      reject(new Error("YouTube is unavailable"));
    };
    document.head.append(script);
  });
  return api;
}

export type Video = {
  play(): void;
  pause(): void;
  seek(sec: number): void;
  setSpeed(speed: number): void;
  /** Seconds of the video; runs smoothly although YouTube reports it in steps. */
  now(): number;
  dispose(): void;
};

/** Puts the original recording into `box`. `onState` also hears the viewer press YouTube's own buttons. */
export async function openVideo(
  box: HTMLElement,
  videoId: string,
  onState: (state: { playing: boolean; loading: boolean }) => void,
): Promise<Video> {
  const { Player } = await loadApi();
  const element = document.createElement("div");
  box.replaceChildren(element);
  let playing = false;
  let speed = 1;
  let reported = 0;
  let at = 0;

  const player = await new Promise<YouTubePlayer>((resolve, reject) => {
    const made: YouTubePlayer = new Player(element, {
      videoId,
      host: "https://www.youtube-nocookie.com",
      width: "100%",
      height: "100%",
      playerVars: { playsinline: 1, rel: 0, origin: location.origin },
      events: {
        onReady: () => resolve(made),
        onStateChange: ({ data }) => {
          playing = data === PLAYING;
          reported = made.getCurrentTime();
          at = performance.now();
          onState({ playing, loading: data === BUFFERING });
        },
        onError: () => reject(new Error("The video cannot be played here")),
      },
    });
  });

  return {
    play: () => player.playVideo(),
    pause: () => player.pauseVideo(),
    seek(sec) {
      reported = sec;
      at = performance.now();
      player.seekTo(sec, true);
    },
    setSpeed(next) {
      speed = next;
      player.setPlaybackRate(next);
    },
    now() {
      if (!playing) {
        return reported;
      }
      const time = player.getCurrentTime();
      const clock = performance.now();
      const guess = reported + ((clock - at) / 1000) * speed;
      // A new report far from the guess is a jump; a near one only corrects the clock a little.
      const next =
        Math.abs(time - guess) > 0.4 ? time : guess + (time - guess) * 0.04;
      reported = next;
      at = clock;
      return next;
    },
    dispose: () => player.destroy(),
  };
}
