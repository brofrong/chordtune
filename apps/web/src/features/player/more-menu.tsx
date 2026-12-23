"use client";

import {
  Bookmark,
  Guitar,
  Heart,
  Link2,
  Minus,
  Pencil,
  Plus,
  Printer,
  Trash2,
} from "lucide-react";
import { useTranslations } from "next-intl";

import { useToast } from "@/components/toast";
import { Segmented } from "@/components/ui/segmented";
import { Switch } from "@/components/ui/switch";
import { ExportSong } from "@/features/import/export-song";
import { profileHref } from "@/features/profile/links";
import { isCapacitor } from "@/features/song/links";
import type { SongActionsState } from "@/features/song/use-song-actions";
import { Versions } from "@/features/song/versions";
import { Link } from "@/i18n/navigation";
import { formatCount } from "@/lib/format";
import type { ArrangementView } from "@/lib/trpc";
import { cn } from "@/lib/utils";

import type { SongPlayer, Source } from "./engine";
import { Fold } from "./fold";
import type { Sheet } from "./sheet";
import { usePlayerState } from "./use-player";

type SoundSource = Exclude<Source, "mic">;

/** Everything that is not needed every minute. */
export function MoreMenu({
  player,
  sheet,
  sources,
  simple,
  capo,
  transpose,
  onTranspose,
  shapes,
  onShapes,
  textStep,
  onTextStep,
}: {
  player: SongPlayer;
  sheet: Sheet;
  sources: SoundSource[];
  /** `null` when the song has nothing to simplify. */
  simple: { on: boolean; onChange: (on: boolean) => void } | null;
  /** The capo picker; none for a bass and in the editor, where the author sets it. */
  capo: React.ReactNode;
  transpose: number;
  /** None in the editor. */
  onTranspose: ((semitones: number) => void) | null;
  shapes: boolean;
  onShapes: (shown: boolean) => void;
  textStep: { value: number; min: number; max: number };
  onTextStep: (value: number) => void;
}) {
  const t = useTranslations("player");
  const metronome = usePlayerState(player, (state) => state.metronome);
  const countIn = usePlayerState(player, (state) => state.countIn);
  const loop = usePlayerState(player, (state) => state.loop);
  const source = usePlayerState(player, (state) => state.source);

  const loopSection = (on: boolean) => {
    const bar = player.position();
    const span = sheet.blocks.findLast(
      (block) => block.span && block.span.start <= bar + 1e-6,
    )?.span;
    player.setLoop(on && span ? { from: span.start, to: span.end } : null);
  };

  return (
    <div className="flex flex-col">
      <Rule />
      {simple && (
        <Toggle
          label={t("simple")}
          checked={simple.on}
          onChange={simple.onChange}
        />
      )}
      {capo && <Setting label={t("capo")}>{capo}</Setting>}
      {onTranspose && (
        <Setting label={t("transpose")}>
          <Stepper
            value={
              transpose === 0
                ? "0"
                : `${transpose > 0 ? "+" : "−"}${Math.abs(transpose)}`
            }
            down={t("lower")}
            up={t("higher")}
            onDown={() => onTranspose(Math.max(-11, transpose - 1))}
            onUp={() => onTranspose(Math.min(11, transpose + 1))}
          />
        </Setting>
      )}
      <Rule />
      {sources.length > 1 && (
        // The switch names itself: three words fill the row.
        <Segmented
          label={t("source")}
          options={sources.map((id) => ({ id, label: t(`sources.${id}`) }))}
          value={source === "mic" ? null : source}
          onChange={(next) => player.setSource(next)}
          className="my-1 w-full"
        />
      )}
      {/* A named part is repeated by a tap on its name. */}
      {sheet.blocks.every(({ label }) => label === null) && (
        <Toggle
          label={t("loop")}
          checked={loop !== null}
          onChange={loopSection}
        />
      )}
      <Fold
        label={t("viewAndRhythm")}
        note={[metronome && t("metronome"), countIn && t("countIn")]
          .filter(Boolean)
          .join(", ")}
      >
        <Toggle
          label={t("metronome")}
          checked={metronome}
          onChange={(on) => player.setMetronome(on)}
        />
        <Toggle
          label={t("countIn")}
          checked={countIn}
          onChange={(on) => player.setCountIn(on)}
        />
        <Toggle label={t("shapes")} checked={shapes} onChange={onShapes} />
        <Setting label={t("textSize")}>
          <Stepper
            value="Aa"
            down={t("smaller")}
            up={t("bigger")}
            onDown={() =>
              onTextStep(Math.max(textStep.min, textStep.value - 1))
            }
            onUp={() => onTextStep(Math.min(textStep.max, textStep.value + 1))}
          />
        </Setting>
      </Fold>
    </div>
  );
}

/** Likes, saves, plays and the link. */
export function SongMenu({
  actions,
  copy,
}: {
  actions: SongActionsState;
  /** The song kept on this device. */
  copy: { saved: boolean; busy: boolean; toggle: () => Promise<boolean> };
}) {
  const t = useTranslations("song");
  const tPlayer = useTranslations("player");
  const toast = useToast();
  const { stats, me, pending, online } = actions;
  return (
    <div className="flex flex-col">
      <div className="grid grid-cols-4 gap-1 pb-1">
        <Action
          label={t("like")}
          pressed={me.liked}
          disabled={!online || pending}
          onClick={() => void actions.toggleLike()}
          className={me.liked ? "text-like" : undefined}
          note={stats.likes > 0 ? formatCount(stats.likes) : t("like")}
        >
          <Heart fill={me.liked ? "currentColor" : "none"} />
        </Action>
        <Action
          label={t("save")}
          pressed={copy.saved}
          disabled={copy.busy}
          onClick={async () => {
            try {
              if (await copy.toggle()) {
                toast(t("savedOfflineToast"));
              }
            } catch {
              toast(t("actionFailed"), "error");
            }
          }}
          className={copy.saved ? "text-saved" : undefined}
          note={tPlayer(copy.saved ? "saved" : "save")}
        >
          <Bookmark fill={copy.saved ? "currentColor" : "none"} />
        </Action>
        <Action
          label={t("played")}
          onClick={() => void actions.addPlayed()}
          note={me.played > 0 ? formatCount(me.played) : t("played")}
        >
          <Guitar />
        </Action>
        <Action
          label={t("copyLink")}
          onClick={async () => {
            await navigator.clipboard
              ?.writeText(window.location.href)
              .catch(() => {});
            toast(t("linkCopied"));
          }}
          note={tPlayer("link")}
        >
          <Link2 />
        </Action>
      </div>
    </div>
  );
}

/** Other arrangements of the song, its files and who wrote this one. */
export function SongInfo({
  arrangement,
  basics,
  actions,
  isAuthor,
  onDelete,
}: {
  arrangement: ArrangementView;
  /** Key and tempo: a phone has no room for them over the song. */
  basics: readonly string[];
  actions: SongActionsState;
  isAuthor: boolean;
  onDelete: () => void;
}) {
  const t = useTranslations("song");
  const tPlayer = useTranslations("player");
  const { author } = arrangement;
  const { versions, signedIn, stats } = actions;
  // Someone else's song becomes the viewer's own copy, once: after that they fix the copy.
  const canCopy = signedIn && !isAuthor && !versions?.yours;
  return (
    <div className="flex flex-col">
      <Rule />
      {versions && <Versions arrangement={arrangement} versions={versions} />}
      {/* The app's web view has nowhere to download to. */}
      {!isCapacitor && (
        <ExportSong arrangement={arrangement}>
          <button
            type="button"
            aria-label={tPlayer("print")}
            title={tPlayer("print")}
            onClick={() => window.print()}
            className={cn(quiet, "text-muted-foreground")}
          >
            <Printer className="size-4" />
          </button>
        </ExportSong>
      )}
      <div className="flex items-center gap-1 px-1 pt-1 text-muted-foreground text-xs">
        <span className="min-w-0 flex-1 px-2 leading-snug">
          {/* An author knows whose it is. */}
          {!isAuthor && (
            <span className="block truncate">
              {author?.username ? (
                <Link
                  href={profileHref(author.username)}
                  className="underline-offset-4 hover:text-foreground hover:underline"
                >
                  {t("by", { name: author.name || author.username })}
                </Link>
              ) : (
                t("by", { name: author?.name || t("anonymous") })
              )}
            </span>
          )}
          <span className="block tabular-nums">
            {basics.length > 0 && (
              <span className="md:hidden">{basics.join(" · ")} · </span>
            )}
            <span className="whitespace-nowrap">
              {arrangement.status === "draft"
                ? t("private")
                : tPlayer("viewCount", { count: stats.views })}
            </span>
          </span>
        </span>
        {isAuthor && (
          <button
            type="button"
            aria-label={t("delete.title")}
            title={t("delete.confirm")}
            onClick={onDelete}
            className={quiet}
          >
            <Trash2 className="size-4" />
          </button>
        )}
        {(isAuthor || canCopy) && (
          <Link
            href={{ pathname: "/songs/new", query: { edit: arrangement.id } }}
            className="flex h-10 shrink-0 items-center gap-1.5 rounded-full px-3 text-foreground text-sm outline-none transition-colors hover:bg-surface-2 focus-visible:ring-3 focus-visible:ring-ring"
          >
            <Pencil className="size-4" />
            {t(isAuthor ? "fix" : "fixCopy")}
          </Link>
        )}
      </div>
    </div>
  );
}

const quiet =
  "flex size-10 shrink-0 items-center justify-center rounded-full outline-none transition-colors hover:bg-surface-2 hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring";

function Action({
  label,
  note,
  pressed,
  className,
  children,
  ...props
}: React.ComponentProps<"button"> & {
  label: string;
  note: string;
  pressed?: boolean;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={pressed}
      title={label}
      className={cn(
        "flex h-15 flex-col items-center justify-center gap-1 rounded-xl text-foreground outline-none transition-colors hover:bg-surface-2 focus-visible:ring-3 focus-visible:ring-ring disabled:opacity-50 [&_svg]:size-5",
        className,
      )}
      {...props}
    >
      {children}
      <span className="text-muted-foreground text-xs leading-none tabular-nums">
        {note}
      </span>
    </button>
  );
}

const Rule = () => <hr className="mx-3 my-1 border-border" />;

function Setting({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-h-11 items-center justify-between gap-3 pr-2 pl-3">
      <span className="truncate">{label}</span>
      {children}
    </div>
  );
}

function Toggle({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="flex min-h-11 cursor-pointer items-center justify-between gap-3 rounded-xl pr-2 pl-3 transition-colors hover:bg-surface-2/50">
      <span className="truncate">{label}</span>
      <Switch checked={checked} onCheckedChange={onChange} />
    </label>
  );
}

function Stepper({
  value,
  down,
  up,
  onDown,
  onUp,
}: {
  value: string;
  down: string;
  up: string;
  onDown: () => void;
  onUp: () => void;
}) {
  return (
    <span className="-mr-1 flex items-center text-muted-foreground">
      <button
        type="button"
        aria-label={down}
        onClick={onDown}
        className={quiet}
      >
        <Minus className="size-4" />
      </button>
      <span className="min-w-7 text-center font-medium text-foreground tabular-nums">
        {value}
      </span>
      <button type="button" aria-label={up} onClick={onUp} className={quiet}>
        <Plus className="size-4" />
      </button>
    </span>
  );
}
