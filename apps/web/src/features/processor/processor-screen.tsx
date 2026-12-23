"use client";

import type { FxSlot } from "@chordtune/audio";
import { rigPreset } from "@chordtune/audio";
import { ChevronDown, Music2 } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { usePathname, useRouter } from "@/i18n/navigation";
import { cn } from "@/lib/utils";

import { ChainStrip, type OpenPart } from "./chain-strip";
import { DevicePanel } from "./device-panel";
import { DeviceShelf } from "./device-shelf";
import { GuitarSwitch } from "./guitar-switch";
import { InputPanel } from "./input-panel";
import { wakeLiveRig } from "./live-rig";
import { isLive } from "./live-state";
import { Notice } from "./notice";
import { OutputPanel } from "./output-panel";
import { useSongTones } from "./song-tone";
import { devicesOf } from "./tone";
import { ToneActions } from "./tone-actions";
import { toneNow } from "./tone-history";
import { TonePicker } from "./tone-picker";
import { toneActions, wakeTone } from "./tone-store";
import { readShared } from "./tone-text";
import { TryOut } from "./try-out";
import { TunerSheet } from "./tuner-sheet";
import { useLiveState } from "./use-live";
import { isTouched, useToneHistory, useToneName } from "./use-tone";

/** Takes the tone out of `/processor?tone=…` once and cleans the address. */
function useSharedTone() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const t = useTranslations("processor");
  const code = params.get("tone");
  const name = params.get("name");
  const taken = useRef<string | null>(null);
  useEffect(() => {
    if (!code || taken.current === code) return;
    taken.current = code;
    const shared = readShared(code);
    if (shared) {
      wakeTone();
      toneActions.take({
        rig: shared.rig,
        name: name?.trim().slice(0, 60) || t("sharedTone"),
        presetId: null,
        ownId: null,
      });
    }
    router.replace(pathname, { scroll: false });
  }, [code, name, pathname, router, t]);
}

export function ProcessorScreen() {
  const t = useTranslations("processor");
  const locale = useLocale();
  const history = useToneHistory();
  const tone = toneNow(history);
  const name = useToneName(tone);
  const song = useSongTones();
  useSharedTone();
  useEffect(wakeLiveRig, []);

  const live = isLive(useLiveState());
  const [wanted, setWanted] = useState<OpenPart | null>(null);
  const [picking, setPicking] = useState(false);
  const [adding, setAdding] = useState(false);
  const [tuning, setTuning] = useState(false);

  const devices = devicesOf(tone.rig);
  const output = tone.rig.chain.at(-1) as FxSlot<"output">;
  // The amp says the most about a tone, so it is open until something else is chosen.
  const open: OpenPart =
    wanted === "input" ||
    wanted === "output" ||
    devices.some(({ id }) => id === wanted)
      ? wanted!
      : (devices.find(({ type }) => type === "amp")?.id ??
        devices[0]?.id ??
        "input");
  const place = devices.findIndex(({ id }) => id === open);
  const preset = tone.name ? undefined : rigPreset(tone.presetId ?? "");
  const about = preset?.about[locale];

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-3 px-4 pt-1 pb-4 md:gap-5 md:px-8 md:pt-4">
      <div className="flex flex-col gap-x-6 gap-y-1 md:flex-row md:items-end">
        <div className="min-w-0 flex-1">
          <h1 className="sr-only">{t("title")}</h1>
          <button
            type="button"
            aria-haspopup="dialog"
            aria-expanded={picking}
            onClick={() => setPicking((now) => !now)}
            className="group/name flex max-w-full items-center gap-2 rounded-2xl text-left outline-none focus-visible:ring-3 focus-visible:ring-ring"
          >
            <span className="text-balance font-semibold text-3xl leading-[1.1] tracking-[-0.04em] md:text-[2.75rem]">
              {name}
            </span>
            <span className="grid size-9 shrink-0 place-items-center rounded-full bg-surface-2 transition-colors group-hover/name:bg-primary group-hover/name:text-primary-foreground">
              <ChevronDown className="size-5" />
              <span className="sr-only">{t("chooseTone")}</span>
            </span>
          </button>
          <p className="mt-1.5 flex min-h-5 items-center md:flex-wrap gap-x-2 text-muted-foreground text-sm">
            {song && (
              <button
                type="button"
                onClick={() => setPicking(true)}
                className="flex min-w-0 shrink-0 items-center gap-1.5 font-medium text-chord outline-none hover:underline focus-visible:underline"
              >
                <Music2 className="size-4" />
                {song.title}
              </button>
            )}
            {isTouched(tone) && preset ? (
              <>
                <span>{t("touched")}</span>
                <button
                  type="button"
                  onClick={() => toneActions.takePreset(preset, tone.rig.tempo)}
                  className="text-chord outline-none hover:underline focus-visible:underline"
                >
                  {t("restore")}
                </button>
              </>
            ) : (
              about && <span className="max-md:truncate">{about}</span>
            )}
          </p>
        </div>
        <ToneActions
          history={history}
          tone={tone}
          name={name}
          className="-ml-2.5 md:ml-0"
        />
      </div>

      <div className="flex gap-2 md:gap-3">
        <GuitarSwitch className="min-w-0 flex-1" />
        <TryOut
          // A phone has room for one of the two: with the guitar on nobody needs a phrase.
          className={cn("shrink-0 md:w-80", live && "max-md:hidden")}
        />
        <Button
          variant="secondary"
          aria-label={t("tuner")}
          title={t("tuner")}
          onClick={() => setTuning(true)}
          className="size-14 max-[345px]:size-12 md:size-16"
        >
          <TunerIcon />
        </Button>
      </div>
      <Notice />

      <ChainStrip
        devices={devices}
        open={open}
        onOpen={setWanted}
        onAdd={() => setAdding(true)}
      />
      {open === "input" ? (
        <InputPanel />
      ) : open === "output" ? (
        <OutputPanel slot={output} />
      ) : (
        devices[place] && (
          <DevicePanel
            key={open}
            slot={devices[place]}
            tempo={tone.rig.tempo}
            first={place === 0}
            last={place === devices.length - 1}
            onRemove={() => {
              setWanted(
                devices[place + 1]?.id ?? devices[place - 1]?.id ?? null,
              );
              toneActions.remove(open);
            }}
          />
        )
      )}

      <TonePicker
        open={picking}
        onOpenChange={setPicking}
        tone={tone}
        song={song}
      />
      <DeviceShelf
        open={adding}
        count={devices.length}
        onOpenChange={setAdding}
        onAdded={setWanted}
      />
      <TunerSheet open={tuning} onOpenChange={setTuning} />
    </div>
  );
}

/** A tuning fork. */
function TunerIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      className="size-6"
    >
      <path d="M8 3v7a4 4 0 0 0 8 0V3M12 14v7" />
    </svg>
  );
}
