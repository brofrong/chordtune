import { describe, expect, test } from "bun:test";

import { DEMO_TRACKS, type DemoTrack } from "./demo-track";
import { RIG_PRESETS } from "./presets";
import { renderPreset, TARGET_LUFS, trackFor } from "./render";
import { parseRig } from "./rig";
import { partOfInstrument, soundKey, suggestPresets } from "./suggest";
import { RATE } from "./test-signals";

const ids = (query: Parameters<typeof suggestPresets>[0]) =>
  suggestPresets(query).map(({ preset }) => preset.id);

describe("presets", () => {
  test("are valid rigs with their own ids that end in a limited output", () => {
    expect(new Set(RIG_PRESETS.map(({ id }) => id)).size).toBe(
      RIG_PRESETS.length,
    );
    for (const { rig } of RIG_PRESETS) {
      expect(parseRig(rig)).toEqual(rig);
      expect(rig.chain.at(-1)?.type).toBe("output");
    }
  });

  test("are about equally loud and much faster than real time", () => {
    const tracks = new Map<DemoTrack, Float32Array>();
    let heaviest = 0;
    for (const preset of RIG_PRESETS) {
      const name = trackFor(preset);
      const track =
        tracks.get(name) ?? DEMO_TRACKS[name](RATE).slice(0, 4 * RATE);
      tracks.set(name, track);
      const { lufs, peak, load } = renderPreset(preset, track);
      heaviest = Math.max(heaviest, load);
      expect({
        id: preset.id,
        level: Math.abs(lufs - TARGET_LUFS) < 3.5 ? "even" : lufs,
      }).toEqual({ id: preset.id, level: "even" });
      expect(peak).toBeLessThan(0);
    }
    // 10% on an M1 Pro; the rest is for slow and busy machines.
    expect(heaviest).toBeLessThan(0.6);
  }, 60000);
});

describe("name matching", () => {
  test("spelling and alphabet do not matter", () => {
    for (const [a, b] of [
      ["Металлика", "Metallica"],
      ["Земфира", "Zemphira"],
      ["Гореть", "Goret'"],
      ["Группа крови", "gruppa krovi"],
      ["Король и Шут", "Korol i Shut"],
      ["The Police", "police"],
      ["Sigur Rós", "sigur ros"],
      ["Ария", "Ariya"],
    ]) {
      expect(soundKey(a).replace(/i+/g, "i")).toBe(
        soundKey(b).replace(/i+/g, "i"),
      );
    }
  });

  test("tells the part from the name of a track", () => {
    expect(partOfInstrument("Бас-гитара")).toBe("bass");
    expect(partOfInstrument("Electric Bass (finger)")).toBe("bass");
    expect(partOfInstrument("Соло гитара")).toBe("lead");
    expect(partOfInstrument("Acoustic Guitar (steel)")).toBe("acoustic");
    expect(partOfInstrument("Ритм")).toBe("rhythm");
    expect(partOfInstrument("Distortion Guitar")).toBeNull();
    expect(partOfInstrument()).toBeNull();
  });
});

describe("suggestions", () => {
  test("the part of the very song comes first", () => {
    const song = "Группа крови";
    for (const artist of ["Кино", "КИНО", "Kino", "Виктор Цой", "Кино (Цой)"]) {
      expect(ids({ artist, song, instrument: "Соло" })[0]).toBe(
        "kino-gruppa-krovi-lead",
      );
      expect(ids({ artist, song, instrument: "Rhythm guitar" })[0]).toBe(
        "kino-gruppa-krovi-rhythm",
      );
      expect(ids({ artist, song, instrument: "bass" })[0]).toBe("kino-bass");
    }
    expect(
      ids({ artist: "Кино", song: "Gruppa krovi (Live)", instrument: "solo" }),
    ).toContain("kino-gruppa-krovi-lead");
  });

  test("another song gets the sound of the artist", () => {
    expect(ids({ artist: "Кино", song: "Пачка сигарет" })[0]).toBe("kino");
    expect(ids({ artist: "Splean", song: "Выхода нет" })[0]).toBe("splin");
    expect(ids({ artist: "Б2" })[0]).toBe("chime");
    expect(ids({ artist: "АС/DC", instrument: "Lead" })[0]).toBe("acdc-lead");
    expect(ids({ artist: "RHCP", song: "Under The Bridge" })[0]).toBe(
      "rhcp-under-the-bridge",
    );
    expect(ids({ artist: "Metalica", song: "Nothing else matters" })[0]).toBe(
      "metallica-clean",
    );
    expect(
      ids({ artist: "Nirvana", song: "Come as You Are - Remastered 2021" })[0],
    ).toBe("nirvana-come-as-you-are");
  });

  test("says why, and never comes back empty or with the wrong instrument", () => {
    expect(
      suggestPresets({ artist: "Lumen", song: "Гореть" })[0],
    ).toMatchObject({ reason: "song", preset: { id: "lumen-goret" } });
    expect(suggestPresets({ artist: "Lumen", song: "Сид" })[0].reason).toBe(
      "artist",
    );
    const unknown = suggestPresets({ artist: "Никто", instrument: "бас" });
    expect(unknown.length).toBeGreaterThan(1);
    for (const { preset, reason } of unknown) {
      expect(preset.instrument).toBe("bass");
      expect(reason).toBe("instrument");
    }
    for (const { preset } of suggestPresets({ artist: "Кино" })) {
      expect(preset.instrument).toBe("guitar");
    }
    expect(ids({ artist: "Кино", instrument: "Acoustic guitar" })[0]).toBe(
      "acoustic",
    );
    expect(ids({ artist: "" })).toContain("clean");
  });

  test("short names do not catch look-alikes", () => {
    for (const artist of [
      "U21",
      "Кинопробы",
      "Арена",
      "Кипятком",
      "Queensrÿche",
    ]) {
      expect(
        suggestPresets({ artist }).every(
          ({ reason }) => reason === "instrument",
        ),
      ).toBe(true);
    }
  });
});
