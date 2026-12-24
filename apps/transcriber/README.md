# Transcriber

Audio file, MIDI file or YouTube link in, first draft of the song out: the parts as notes, chords,
beats and bars, key, tempo, sections, timed lyrics. Everything runs locally on open models. The
result is a `ScoreDraft` ([schema.json](schema.json), [models.py](src/transcriber/models.py)).

## Run

Needs [uv](https://docs.astral.sh/uv/) and ffmpeg; YouTube also needs deno, node or bun on the PATH.

```sh
cd apps/transcriber
uv sync
uv run transcribe song.mp3 -o out --artist Кино --title "Группа крови"   # or a MIDI file, or a YouTube link
uv run serve                                                             # http://127.0.0.1:4100
uv run python -m transcriber.batch songs.json audio/ drafts/             # a list of files, resumable
uv run pytest
```

`out/` gets `draft.json`, `stems/*.m4a`, `source.m4a` and `preview.mid`. The models (about 3 GB) are
fetched on first use into `~/.cache/chordtune-transcriber`, never into the repository.

Artist and title are worth giving: with them the published words are used (see Lyrics).

### HTTP

| Request                                                                                | Answer                                                                    |
| -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| `POST /jobs` multipart `file`, or JSON `{url}`; optional `title`, `artist`, `language` | `{id}`                                                                    |
| `GET /jobs/:id`                                                                        | `{status: queued\|running\|done\|failed, stage, progress, error, draft?}` |
| `GET /jobs/:id/stems/:name`                                                            | the stem as AAC, with Range                                               |
| `DELETE /jobs/:id`                                                                     | 204, stops it if it runs                                                  |

One job at a time, each in its own process. The queue is on disk and survives a restart. Links go to
YouTube only: the video id is taken out and the address rebuilt, nothing goes through a shell.
Requests with an `Origin` header are refused, so a web page cannot reach the service through a
visitor's browser. It does not listen on a public address without a token.

| Variable                                           | Default                                        |                                               |
| -------------------------------------------------- | ---------------------------------------------- | --------------------------------------------- |
| `TRANSCRIBER_TOKEN`                                | none                                           | bearer token                                  |
| `TRANSCRIBER_HOST`, `_PORT`                        | 127.0.0.1, 4100                                |                                               |
| `TRANSCRIBER_ORIGINS`                              | none                                           | web origins let in                            |
| `TRANSCRIBER_MAX_MB`, `_MAX_SECONDS`, `_MAX_QUEUE` | 200, 900, 50                                   | limits                                        |
| `TRANSCRIBER_CACHE`, `_DATA`                       | `~/.cache/chordtune-transcriber`, `jobs` in it | models, jobs                                  |
| `TRANSCRIBER_DEVICE`                               | CUDA, then Apple GPU, then CPU                 | `cuda`, `mps`, `cpu`                          |
| `TRANSCRIBER_SEPARATOR`                            | `bsroformer`                                   | `htdemucs_6s`: lighter, less clean            |
| `TRANSCRIBER_LRCLIB`                               | 1                                              | 0: do not look lyrics up; nothing is sent out |

### Docker

[Dockerfile](Dockerfile) is for a server with an NVIDIA GPU. **CUDA is untested**: there was no such
machine. The CPU variant (`--build-arg DEVICE=cpu`) was built and run on Linux.

## Models

| Step                              | Model                                                                                       | Why                                                                      | Licence                                                 |
| --------------------------------- | ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ | ------------------------------------------------------- |
| Separation, 6 stems               | BS-RoFormer SW ([weights](https://huggingface.co/koidn/BS-RoFormer-SW-6stem))               | the best open 6-stem model by published scores, ours is not a comparison | code MIT, **weights: not stated, possibly CC BY-NC-SA** |
| Guitar, bass, piano notes         | Kong CRNN, [weights by X. Riley](https://huggingface.co/xavriley/midi-transcription-models) | best open guitar model; guitar and bass are averaged with the piano one  | MIT                                                     |
| Voice; guitar in heavy distortion | Basic Pitch, ONNX                                                                           | hears what the CRNN loses                                                | Apache-2.0                                              |
| Drums                             | [ADTOF](https://github.com/xavriley/ADTOF-pytorch)                                          | kick, snare, toms, hi-hat, cymbals                                       | **weights CC BY-NC-SA 4.0**                             |
| Beats                             | Beat This! `final0`                                                                         | best open tracker; bars are found by our own path on top                 | MIT                                                     |
| Chords                            | lv-chordia (ISMIR 2019 ensemble)                                                            | large vocabulary; decoded on the beat grid with the bass                 | MIT                                                     |
| Words                             | Whisper large-v3-turbo: MLX on a Mac, faster-whisper elsewhere                              | Russian and English                                                      | MIT                                                     |

**Before a commercial launch** replace the separator's and the drum weights, or get permission. The
candidates: htdemucs_6s (MIT code, already wired in) for the first, onsets by band for the second.

[MuScriptor](https://huggingface.co/MuScriptor) (Kyutai, 2026, CC BY-NC) transcribes whole mixes
better than the per-stem models, but its weights are given only to an account that accepts the
licence, so that is the owner's call. It is not wired in.

## How it works

1. The network gives beat activations; a dynamic programme turns them into even beats, moves passages
   that were tracked on the off-beat back to where chords change, and lays bars over them. A bar of
   odd length has to earn itself.
2. Chord probabilities from the mix and from the harmony stems are averaged per beat. A Viterbi path
   prefers changes on bar lines, weighs what the bass plays (that tells D/F# from G) and leaves
   silence without a chord. The key favours the chord that phrases start and end on.
3. Notes are cleaned by instrument (range, polyphony, overtones, leakage) and placed on the grid.
   `startBeat`/`endBeat` are quantised, `start`/`end` are as played.
4. Bars where an instrument plays but its model heard little are listed in `track.weak`. They hold the
   chord tones Basic Pitch heard: a rough guess, not a transcription.
5. Lyrics: Whisper hears each sung passage by itself, so it does not invent text over solos. With
   artist and title known, [LRCLIB](https://lrclib.net) is asked for the published text. It is
   accepted only when enough of its words were heard, or its line times fit; then the words are
   theirs and the times ours. `lyricsSource` says which one it is. Artist and title are sent to
   lrclib.net, nothing else.
6. Sections: a stanza that returns is the chorus; other cuts come from harmony and loudness.

One entry of `beats` is one unit of the meter: a quarter in 4/4 and 3/4, an eighth in 6/8.

## Accuracy

Synthetic songs with known notes, rendered with a sound font and run through everything, separation
included (`eval/synth.py`, `eval/score.py`). Onset within 50 ms and right pitch, F1:

| Song               | Beats | Bars | Chords, root / 7ths | Guitar | Bass | Piano | Drums |
| ------------------ | ----- | ---- | ------------------- | ------ | ---- | ----- | ----- |
| acoustic, strummed | 1.00  | 1.00 | 0.99 / 0.99         | 0.96   |      |       |       |
| pop                | 1.00  | 1.00 | 1.00 / 1.00         | 1.00   | 0.98 | 0.98  | 0.99  |
| rock, overdriven   | 1.00  | 1.00 | 1.00 / 1.00         | 0.74   | 0.90 |       | 0.92  |
| waltz              | 0.90  | 0.88 | 0.99 / 0.99         | 1.00   | 1.00 | 0.96  | 0.99  |

This flatters the models: real recordings are harder. Real songs, bar by bar against public charts:

| Song                     | Bars compared | Root right | Key | Lines starting within 0.2 s of the voice |
| ------------------------ | ------------- | ---------- | --- | ---------------------------------------- |
| Green Day, Good Riddance | 57            | 1.00       | G   | 0.71                                     |
| Кино, Группа крови       | 56            | 1.00       | F#m | 0.85                                     |
| Lumen, Гореть            | 36            | 0.94       | Gm  | 0.92                                     |
| The Cranberries, Zombie  | 68            | 0.88       | Em  | not measured                             |

The last column compares line starts with places where the voice comes in after a pause. In Zombie the
misses are D/F# heard as G. In home recordings on a phone or laptop (one guitar) the loop Am F C G came
out right in all 16 bars, and so did two of three takes of ten separate chords.

Words before the lookup: 83% right in Группа крови, 97-98% in the other two; with it, 99-100%.

## Speed

M1 Pro, 32 GB: a song takes about 1.2 times its length (1.0 to 2.1 over a night batch of 40 songs, none
failed). About half of it is separation on the GPU; then notes on the CPU and lyrics on the GPU run
side by side. With the stems kept (`--again --reuse`) it is about half. On a CUDA card everything should be faster, not measured.

Without a GPU the separator is htdemucs_6s: 0.4 of the song's length on this Mac's CPU, against more
than seven times the length for BS-RoFormer. On Linux in Docker with 4 cores a 12-second clip went
through whole, words included, in about 3 minutes on a busy machine; expect a song to take several
times its length.

Memory peaks at about 6 GB. The environment is 1.6 GB, the models 4 GB with both Whisper builds.

## Weak spots

- Distorted guitar: rhythm and harmony are right, single notes often are not. See `weak`.
- Two guitars come out as one part. Strings and synths are all in `other`.
- Inversions and sus chords are the likeliest wrong names; ninths and altered chords are not named.
- Songs with free tempo, or a single unaccompanied note at a time: there is no beat to find, and the
  grid is then a plain 120 bpm with a warning.
- Which half of a 4/4 bar comes first can be wrong when chords change twice a bar.
- The drum model knows five classes: open and closed hi-hat, and crash and ride, are not told apart.
- Without artist and title the words are Whisper's; sung Russian loses up to one word in six.
- Guitar tone (steel, clean, overdriven, distorted) is a guess from three measures; nylon is never
  chosen.
