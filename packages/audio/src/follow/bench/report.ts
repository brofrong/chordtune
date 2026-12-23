import { recordTake, scoreTake, summarize, type Summary } from "./run";
import { NOTE_SCENARIOS, SCENARIOS } from "./scenarios";

// How well the follower does on synthetic playing, 10–15 seconds a seed and mode:
// bun packages/audio/src/follow/bench/report.ts chords|notes [seeds] [first seed]
// Costs were chosen on seeds 1–3; other seeds tell whether a change is a real one.
const [mode = "chords", seeds = "1", first = "1"] = process.argv.slice(2);

const percent = (share: number) => (share * 100).toFixed(1);
const number = (value: number, digits = 0) =>
  Number.isNaN(value) ? "" : value.toFixed(digits);

function row(name: string, s: Summary) {
  return {
    scenario: name,
    "near %": percent(s.near),
    "exact %": percent(s.exact),
    "median ms": number(s.medianLatencyMs),
    "p90 ms": number(s.p90LatencyMs),
    "missed %": percent(s.missed),
    "silent moves": s.silentMoves,
    "found again s": number(s.recoverySec, 2),
    "never found": s.jumps ? `${s.lost}/${s.jumps}` : "",
  };
}

const all = (mode === "notes" ? NOTE_SCENARIOS : SCENARIOS).map((scenario) => ({
  scenario,
  scores: scenario.songs.flatMap((song) =>
    Array.from({ length: Number(seeds) }, (_, i) =>
      scoreTake(recordTake(scenario, song, Number(first) + i)),
    ),
  ),
}));
console.table([
  ...all.map(({ scenario, scores }) => row(scenario.name, summarize(scores))),
  row("all", summarize(all.flatMap(({ scores }) => scores))),
]);
