# Guitar amp and effects

Pedals, amp, cabinet and rack as plain TypeScript over `Float32Array`. The same engine plays a live
guitar, the synthesised guitar of a song and an audio stem. No names of real products appear in
ids or labels; the comments and this file name what a sound was modelled on.

## Using it

```ts
import {
  rigPreset,
  suggestInputGainDb,
  suggestPresets,
} from "@chordtune/audio";
import { createRigNode, openLiveInput } from "@chordtune/audio/browser";

// A live guitar. Call from a tap.
const live = await openLiveInput({ deviceId, channel: 1 });
const rig = await createRigNode(live.context, rigPreset("crunch")!.rig, {
  inputGainDb: 12,
});
live.connect(rig);
if (live.muted) askToPutHeadphonesOn(() => live.setMuted(false));
const stopMeter = rig.onMeter(({ input, output, gateOpen }) =>
  draw(input, output, gateOpen),
);

// A knob, a footswitch, another preset.
rig.setParam("amp", "gain", 6.5);
rig.setEnabled("delay", false);
rig.setRig(
  suggestPresets({
    artist: "Кино",
    song: "Группа крови",
    instrument: "Соло",
  })[0].preset.rig,
);
save(serializeRig(rig.rig)); // parseRig() reads it back and rejects or clamps what is wrong

// A track of the song, or a stem.
synth.connect(rig.input);
rig.output.connect(context.destination);
```

- `FX_MODULES` describes every module: category, parameters, range, default, unit, curve, choices.
  Draw knobs from it with `fxKnobPosition` / `fxKnobValue`.
- Texts live with the interface. Keys: `fx.<type>.name`, `fx.<type>.params.<param>`,
  `fx.<type>.options.<param>.<value>`. Presets carry their own `name` and `about` in ru and en.
- Input level matters: gain, gates and compressors are set for hard strums that peak at
  `REFERENCE_PEAK_DB` (−10 dB) on the input meter. A guitar straight into an interface usually needs
  about +12 dB; `suggestInputGainDb` works it out from the meter. The strum synthesiser needs about
  −10 dB when taken after its master gain and −5 dB before it.
- `setTempo` drives synced delays. A preset's own tempo is only a starting point.
- `openLiveInput` starts muted when the input looks like a microphone and the output is not known to
  be headphones. There is no howl detector behind it.

## Decisions

- **Slices of 32 samples.** The engine cuts every block into these, so any block size gives the same
  sound. Nothing is allocated while playing, except when the chain changes: the new one is built on
  the audio thread and faded to over 40 ms.
- **No clicks.** Knobs glide (two one-poles of 8 ms), filters interpolate coefficients, switching a
  pedal fades over 12 ms.
- **Aliasing.** Drives and amps run at 8× (the jazz amp at 4×) between elliptic half-band filters of
  at least 110 dB, and clip with antiderivative antialiasing. IIR filters because linear-phase ones
  would add delay to a live guitar.
- **Tone stacks** solve the real three-knob network with the parts of each amp family, so the knobs
  interact as they do on an amp.
- **Cabinets** are responses drawn from curves of what such cabinets and microphones do, minimum
  phase, with seeded cone breakup. No recorded response is shipped, so there is nothing to license.
  `cab: "user"` with `setImpulse` takes someone's own.
- **Mono until the last drive or amp**, stereo after it: that is how a floor unit is wired and it
  halves the cost. `stereo: true` keeps both channels all the way, for stems.
- **The worklet is a committed string**, `browser/fx-worklet.generated.ts`: Turbopack copies worklet
  files as they are, TypeScript and imports included. After changing anything it contains, run
  `bun src/browser/fx-build.ts`; a test fails while it is stale.
- **Presets are levelled** to −16 LUFS on the average of the synthesised guitar and recordings of a
  real one. `bun src/fx/render.ts` prints how far each is off and writes wav files with `--out`.

## Numbers

Apple M1 Pro, 48 kHz.

| What                                                              | Result                                                                          |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| Tone stack against a separate nodal solution                      | within 0.01 dB, digital against analogue 0.1 dB                                 |
| Aliases of a 5 kHz sine at full gain, below 20 kHz                | at least 65 dB down in every drive and amp, mostly 70 to 90                     |
| Everything bypassed                                               | bit-exact                                                                       |
| Output ceiling                                                    | never above 0.98, whatever goes in                                              |
| Delay of the effects themselves                                   | 0.3 ms from input to peak through amp and cabinet; no block or look-ahead delay |
| Heaviest preset (`pink-floyd-comfortably-numb`), Bun, one process | 9.9 % of real time                                                              |
| A ten-module chain in Chromium's `OfflineAudioContext`            | 6.7 % of real time                                                              |
| Loudness of presets, synthesised guitar                           | mean −16.6 LUFS, −17.8 to −14.6                                                 |
| Loudness of presets, three real takes                             | mean −15.5 LUFS, −19.2 to −12.8; the quiet end is bass presets fed a guitar     |
| Latency reported by headless Chromium with a fake device          | 50 ms, 32 of them the output device                                             |

## Weak spots

- Tones were set by measurements and descriptions, not by ear against the records.
- Presets without a gate, or with a compressor in front of a fuzz, let the hum of single coils
  through in pauses: `police`, `shoegaze`, `pink-floyd-comfortably-numb`, `rock-lead`.
- The output limiter has no look-ahead: a hard hit into an over-loud rig is shaved, not ducked.
- Safari does not tell `outputLatency`, so the estimate there is too low.
- Real latency on an interface, a phone's CPU load and Safari itself have not been measured.

## Where the song presets come from

Settings are translated to our modules, not copied. "By ear" means no reliable source was found.

| Preset                       | Based on                                                                                                                                                                                                                                                                                                                                                |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `kino*`                      | Kasparyan: Yamaha SG200, Boss OD-2, CE-3/BF-2, DD-2, JC-120 and later JCM800 ([equipboard](https://equipboard.com/pros/yuri-kasparyan), [pikabu](https://pikabu.ru/story/zvuk_yuriya_kasparyana_kino_9697060)). The album solo chain (compressor, digital delay, stereo chorus straight into the desk) is from a forum post, a weak source. Bass by ear |
| `splin`                      | A Marshall 800 of Vadim Sergeev, from encyclopedia pages; settings by ear                                                                                                                                                                                                                                                                               |
| `lumen-*`, `bi-2`, `zemfira` | By ear                                                                                                                                                                                                                                                                                                                                                  |
| `nirvana-*`                  | DS-1 with tone 4 and distortion 7, Mesa preamp, Small Clone (guitarworld.com, guitarchalk.com, musicstrive.com)                                                                                                                                                                                                                                         |
| `metallica-*`                | Mark IIC+ with gain 8, bass 3, middle 2, treble 7 and a cut at 750 Hz; JC-120 for cleans (guitarchalk.com, guitarworld.com)                                                                                                                                                                                                                             |
| `pink-floyd-*`               | Dyna Comp, Big Muff, Hiwatt, delay near 480 ms, quiet rotary (gilmourish.com, guitarworld.com, Total Guitar)                                                                                                                                                                                                                                            |
| `rhcp-*`                     | Gain 1, bass 5, middle 7, treble 7, presence 10 (guitarchalk.com)                                                                                                                                                                                                                                                                                       |
| `acdc-*`                     | 2203 with separate settings for both brothers (guitarworld.com)                                                                                                                                                                                                                                                                                         |
| `u2-streets`                 | AC30, dotted eighths at 126 bpm (guitarchalk.com, Kemper forum)                                                                                                                                                                                                                                                                                         |
| `police`                     | Compressor and Electric Mistress near a chorus into a Twin or Marshall (guitarplayer.com, line6.com, reverb.com)                                                                                                                                                                                                                                        |
