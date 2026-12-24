# The band

Plays every part of a song at once, as Songsterr does: strings, bass, drums, keys and a voice, from
the notes in `SongPart`. Works offline after the first play. What is pure lives here and is tested
in bun; what touches Web Audio is in `../browser/band-*.ts`.

## Using it

```ts
import { barAtSec, secAtBar } from "@chordtune/audio";
import { createBandPlayer, keepBandSounds } from "@chordtune/audio/browser";

const player = createBandPlayer();
await player.load({ doc, rhythms, parts, bpm, sound, recording, stems, rigs });
button.onclick = () => player.play(); // from a tap, or the browser keeps the sound off
player.setTrack("guitar-1", { preset: "crunch", volume: 0.6 });
player.setTrack("chords", { muted: false }); // the strumming from the text
player.setLoop({ from: 4, to: 8 });
player.setSource("stems"); // the original; tracks are `stem:<name>`
requestAnimationFrame(() => draw(player.position().bar));

await keepBandSounds(parts); // with a song kept for offline
```

- Positions are bars, fractional, with repeats unrolled. Parts meet by the number of the bar.
- `state` is a new object after every change and never changes by the frame; `position()` is what is
  heard now, with the delay of the headphones taken off.
- `load()` forgets the settings of tracks. `chords` starts muted when there is a guitar part.
- `stems` need `recording.barStarts`; without them `state.hasStems` is false.
- A part's `preset` is looked up in `rigs` first, then among the built-in ones.
- `barAtSec` and `secAtBar` tie a video of the original to the bars.

## How it plays

`arrange()` turns a song into timed notes with their ends. A timer plans the next quarter of a
second (three seconds in a hidden tab), so a seek or a loop only drops what is planned. Every voice
gets its whole envelope at the start: nothing has to be let go later, so nothing can hang.

| Sound                                                | From                                |
| ---------------------------------------------------- | ----------------------------------- |
| Acoustic guitar, `chords`                            | recordings of a steel-string guitar |
| Electric guitars                                     | recordings of a Gretsch, then a rig |
| Bass, drums, keys, organ, strings, winds, voice      | samples in `apps/web/public/band`   |
| Leads, pads; anything whose samples did not load yet | `synth-instruments.ts`              |

General MIDI 29 and 30 get an amp (`crunch`, `classic-rock`) when the part names none.

Strings are played, not just triggered: `perform()` sends the pick down and up, crosses a chord from
string to string, lets the pulse wander by a few milliseconds (late, never early, or a loop would
lose its first note) and gives every hit on a pitch another recording. It works on what is heard
only; `arrange()` and the MIDI file keep the written times. Dead strings and guitars whose samples
did not load come from `string-synth.ts` and `electric-string.ts`.

An amp engine takes a large part of a phone's audio thread, so the player measures one before it
plays a song with several and runs only as many as fit (1 to 6). The rest, and pages without
AudioWorklet, get `band-lite-rig.ts`: a clipper and the same cabinet from the browser's own nodes.
Muted tracks have no rig at all.

Stems are media elements: decoded, five of them would take 400 MB. The browser slows them down
without changing the pitch; the rest follow the first one.

## Samples

20 files, 9.5 MB together, of which the two guitars are 5.4; a song takes the two to five it needs.
The guitars are cut from Meta Steel Guitar and Black And Green Guitars (both CC0), the rest from
MuseScore_General 0.2 (MIT, see `apps/web/public/band/LICENSE.txt`), evened out in loudness and
packed at 4 bits with linear prediction (`pack/adpcm.ts`), which starts on the exact sample, unlike
AAC or MP3. To build them again:

```sh
bun packages/audio/src/band/pack/build.ts MuseScore_General.sf2
bun packages/audio/src/band/pack/build-guitars.ts <steel wav folder> <Samples/green>
```

A file is named by its content and kept in the cache `chordtune-band`.

## Weak spots

- Strings, voice and pads start slowly by nature: 30 to 70 ms after the beat.
- A loop over stems has a short gap where they seek, and slowed stems run about 25 ms ahead.
- One recording per drum and loudness, so fast rolls sound alike.
- Not tried on real phones: the amp budget is measured there, not known.
