"use client";

import {
  Bookmark,
  BookmarkCheck,
  ClipboardCopy,
  Link2,
  Redo2,
  Share2,
  Undo2,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useState } from "react";

import { useToast } from "@/components/toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { useAuthSheet } from "@/features/auth/auth-sheet";
import { isCapacitor } from "@/features/song/links";
import { getPathname } from "@/i18n/navigation";
import { API_URL } from "@/lib/api";
import { cn } from "@/lib/utils";

import { sameSound, type Tone } from "./tone";
import { canRedo, canUndo, type ToneHistory } from "./tone-history";
import { toneActions } from "./tone-store";
import { MAX_NAME, rigToCode, toneQuery } from "./tone-text";
import { useOwnTones } from "./use-own-tones";

/** Undo, compare, keep and share. */
export function ToneActions({
  history,
  tone,
  name,
  className,
}: {
  history: ToneHistory;
  tone: Tone;
  name: string;
  className?: string;
}) {
  const t = useTranslations("processor");

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const { target } = event;
      if (
        !(event.metaKey || event.ctrlKey) ||
        event.key.toLowerCase() !== "z" ||
        (target instanceof HTMLElement &&
          target.closest("input, textarea, [contenteditable]"))
      ) {
        return;
      }
      event.preventDefault();
      if (event.shiftKey) toneActions.redo();
      else toneActions.undo();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div className={cn("flex items-center gap-1", className)}>
      <Button
        variant="ghost"
        size="icon"
        disabled={!canUndo(history)}
        aria-label={t("undo")}
        title={t("undo")}
        onClick={toneActions.undo}
      >
        <Undo2 className="size-5" />
      </Button>
      <Button
        variant="ghost"
        size="icon"
        disabled={!canRedo(history)}
        aria-label={t("redo")}
        title={t("redo")}
        onClick={toneActions.redo}
      >
        <Redo2 className="size-5" />
      </Button>
      <fieldset
        title={t("compare")}
        className="mx-1 flex rounded-full bg-surface-2 p-0.5"
      >
        <legend className="sr-only">{t("compare")}</legend>
        {(["a", "b"] as const).map((side) => (
          <button
            key={side}
            type="button"
            aria-pressed={history.side === side}
            onClick={() => toneActions.side(side)}
            className={cn(
              "size-9 rounded-full font-semibold text-sm uppercase outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring",
              history.side === side
                ? "bg-background text-chord"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {side}
          </button>
        ))}
      </fieldset>
      <SaveButton tone={tone} name={name} />
      <ShareButton tone={tone} name={name} />
    </div>
  );
}

function SaveButton({ tone, name }: { tone: Tone; name: string }) {
  const t = useTranslations("processor");
  const toast = useToast();
  const openAuth = useAuthSheet();
  const { tones, save, signedIn } = useOwnTones();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const mine = tones.find(({ id }) => id === tone.ownId);
  const kept = mine && sameSound(mine.rig, tone.rig);

  const keep = (id?: string) => {
    const title = draft.trim() || name;
    toneActions.rename({ name: title, ownId: save(title, tone.rig, id) });
    setOpen(false);
    toast(t("saved"));
  };
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (next) setDraft(mine?.name ?? name);
        setOpen(next);
      }}
    >
      <PopoverTrigger
        render={
          <Button
            variant="ghost"
            size="icon"
            aria-label={t("save")}
            title={t("save")}
          />
        }
      >
        {kept ? (
          <BookmarkCheck className="size-5 text-chord" />
        ) : (
          <Bookmark className="size-5" />
        )}
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 gap-3 p-4">
        <form
          className="flex flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            keep(mine?.id);
          }}
        >
          <Input
            autoFocus
            value={draft}
            maxLength={MAX_NAME}
            aria-label={t("toneName")}
            placeholder={t("toneName")}
            onFocus={(event) => event.currentTarget.select()}
            onChange={(event) => setDraft(event.target.value)}
          />
          <div className="flex gap-2">
            <Button type="submit" className="flex-1">
              {t("save")}
            </Button>
            {mine && (
              <Button
                type="button"
                variant="secondary"
                className="flex-1"
                onClick={() => keep()}
              >
                {t("saveNew")}
              </Button>
            )}
          </div>
        </form>
        {!signedIn && (
          <p className="text-muted-foreground text-xs">
            {t("savedHere")}{" "}
            <button
              type="button"
              onClick={openAuth}
              className="text-chord underline-offset-4 outline-none hover:underline focus-visible:underline"
            >
              {t("signIn")}
            </button>
          </p>
        )}
      </PopoverContent>
    </Popover>
  );
}

function ShareButton({ tone, name }: { tone: Tone; name: string }) {
  const t = useTranslations("processor");
  const toast = useToast();
  const locale = useLocale();
  const [open, setOpen] = useState(false);
  const link = () => {
    // Inside the app the page's own address means nothing to anyone else.
    const origin = isCapacitor ? API_URL : window.location.origin;
    const path = getPathname({ href: "/processor", locale });
    return `${origin}${path}?${toneQuery(name, tone.rig)}`;
  };
  const copy = async (text: string) => {
    setOpen(false);
    try {
      await navigator.clipboard.writeText(text);
      toast(t("copied"));
    } catch {
      toast(t("notCopied"), "error");
    }
  };
  const share = async () => {
    setOpen(false);
    try {
      await navigator.share({ title: name, url: link() });
    } catch {
      // Closed without choosing.
    }
  };
  const canShare =
    typeof navigator !== "undefined" && typeof navigator.share === "function";
  const itemClass =
    "flex h-11 w-full items-center gap-3 rounded-xl px-3 text-left font-medium text-sm outline-none transition-colors hover:bg-surface-2 focus-visible:bg-surface-2 [&_svg]:size-4 [&_svg]:text-chord";
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            variant="ghost"
            size="icon"
            aria-label={t("share")}
            title={t("share")}
          />
        }
      >
        <Share2 className="size-5" />
      </PopoverTrigger>
      <PopoverContent align="end" className="w-64 gap-0.5">
        <button
          type="button"
          className={itemClass}
          onClick={() => void copy(link())}
        >
          <Link2 />
          {t("copyLink")}
        </button>
        <button
          type="button"
          className={itemClass}
          onClick={() => void copy(rigToCode(tone.rig))}
        >
          <ClipboardCopy />
          {t("copyText")}
        </button>
        {canShare && (
          <button
            type="button"
            className={itemClass}
            onClick={() => void share()}
          >
            <Share2 />
            {t("shareTo")}
          </button>
        )}
      </PopoverContent>
    </Popover>
  );
}
