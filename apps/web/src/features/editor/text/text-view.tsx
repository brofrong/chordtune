"use client";

import type { Diagnostic } from "@chordtune/chord-sheet";
import { CircleHelp } from "lucide-react";
import { useTranslations } from "next-intl";
import { memo, useEffect, useLayoutEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/lib/utils";

import { highlight } from "./highlight";

const LINE = 24;
const OVERSCAN = 20;
const SHOWN_ERRORS = 3;
const HELP: [
  sample: string,
  key:
    | "section"
    | "chord"
    | "bar"
    | "repeat"
    | "rhythm"
    | "part"
    | "note"
    | "pitch"
    | "drums",
][] = [
  ["[Припев] @A", "section"],
  ["${Am}Слово", "chord"],
  ["|${Am}раз |${G}два |", "bar"],
  ["${x2}", "repeat"],
  ["{rhythm A: ↓ ↓↑ ↑↓↑}", "rhythm"],
  ["{start_of_part: guitar-1}", "part"],
  [":8 3.6 (2.4 0.3) r", "note"],
  ["c#4.8", "pitch"],
  ["(bd hh).8 sn", "drums"],
];

const KNOWN_PROBLEMS = [
  [/^Unclosed (.+)$/, "unclosed"],
  [/^Not a chord: (.+)$/, "notChord"],
  [/^Unknown rhythm: (.+)$/, "unknownRhythm"],
  [/^Unknown field: (.+)$/, "unknownField"],
] as const;

/** The whole song as text, with the lines that cannot be read pointed at. */
export function TextView({
  text,
  diagnostics,
  onText,
}: {
  text: string;
  diagnostics: readonly Diagnostic[];
  onText: (text: string) => void;
}) {
  const t = useTranslations("editor.text");
  const scroller = useRef<HTMLDivElement>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  const [view, setView] = useState({ first: 0, last: 60 });
  const lines = text.split("\n");
  const problems = new Map<number, Diagnostic>();
  for (const found of diagnostics) {
    const known = problems.get(found.line);
    if (!known || known.severity === "warning") {
      problems.set(found.line, found);
    }
  }
  const listed = [...problems.values()].sort(
    (a, b) =>
      Number(b.severity === "error") - Number(a.severity === "error") ||
      a.line - b.line,
  );

  useLayoutEffect(() => {
    const element = scroller.current;
    if (!element) {
      return;
    }
    const look = () => {
      const first = Math.max(
        0,
        Math.floor(element.scrollTop / LINE / 10) * 10 - OVERSCAN,
      );
      const last =
        Math.ceil((element.scrollTop + element.clientHeight) / LINE / 10) * 10 +
        OVERSCAN;
      setView((now) =>
        now.first === first && now.last === last ? now : { first, last },
      );
    };
    look();
    element.addEventListener("scroll", look, { passive: true });
    const observer = new ResizeObserver(look);
    observer.observe(element);
    return () => {
      element.removeEventListener("scroll", look);
      observer.disconnect();
    };
  }, []);
  // On a computer one can type at once; on a phone the keyboard would hide half of the text.
  useEffect(() => {
    if (matchMedia("(pointer: fine)").matches) {
      area.current?.focus({ preventScroll: true });
      area.current?.setSelectionRange(0, 0);
    }
  }, []);

  const describe = (message: string) => {
    for (const [pattern, key] of KNOWN_PROBLEMS) {
      const what = pattern.exec(message)?.[1];
      if (what) {
        return t(`problems.${key}`, { what });
      }
    }
    return message;
  };
  const goTo = ({ line, col }: Diagnostic) => {
    const at =
      lines.slice(0, line - 1).reduce((sum, one) => sum + one.length + 1, 0) +
      col -
      1;
    const element = area.current;
    element?.focus({ preventScroll: true });
    element?.setSelectionRange(at, at);
    scroller.current?.scrollTo({
      top: (line - 1) * LINE - scroller.current.clientHeight / 3,
      behavior: "smooth",
    });
  };

  const width = Math.max(...lines.map((line) => line.length)) + 2;
  return (
    <>
      <div
        ref={scroller}
        className="min-h-0 flex-1 overflow-auto overscroll-contain"
      >
        <div
          className="relative mx-auto min-w-full font-mono text-base md:text-[13px]"
          style={{
            height: lines.length * LINE + 64,
            width: `calc(${width}ch + 4rem)`,
          }}
        >
          <div
            aria-hidden
            className="pointer-events-none absolute inset-x-0"
            style={{ top: view.first * LINE }}
          >
            {lines.slice(view.first, view.last).map((line, i) => (
              <TextLine
                // oxlint-disable-next-line react/no-array-index-key
                key={view.first + i}
                number={view.first + i + 1}
                line={line}
                problem={problems.get(view.first + i + 1)?.severity ?? null}
              />
            ))}
          </div>
          <textarea
            ref={area}
            value={text}
            aria-label={t("label")}
            wrap="off"
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            autoComplete="off"
            onChange={(event) => onText(event.target.value)}
            style={{ lineHeight: `${LINE}px` }}
            className="absolute inset-0 resize-none overflow-hidden whitespace-pre bg-transparent pl-12 text-transparent caret-foreground outline-none selection:bg-primary/30 selection:text-transparent"
          />
        </div>
      </div>
      <div className="border-border border-t bg-surface px-3 pt-2 md:px-8">
        <div className="flex items-start gap-3">
          <ul className="flex min-w-0 flex-1 flex-col" aria-live="polite">
            {listed.length === 0 && (
              <li className="flex h-9 items-center text-muted-foreground text-sm">
                {t("fine")}
              </li>
            )}
            {listed.slice(0, SHOWN_ERRORS).map((found) => (
              <li key={found.line}>
                <button
                  type="button"
                  onClick={() => goTo(found)}
                  className={cn(
                    "flex h-9 max-w-full items-center rounded-lg px-1 text-left text-sm outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring",
                    found.severity === "error"
                      ? "text-destructive"
                      : "text-muted-foreground",
                  )}
                >
                  <span className="truncate">
                    {t("problem", {
                      line: found.line,
                      message: describe(found.message),
                    })}
                  </span>
                </button>
              </li>
            ))}
            {listed.length > SHOWN_ERRORS && (
              <li className="px-1 text-muted-foreground text-xs">
                {t("moreProblems", { count: listed.length - SHOWN_ERRORS })}
              </li>
            )}
          </ul>
          <Popover>
            <PopoverTrigger
              render={
                <Button variant="ghost" className="h-9">
                  <CircleHelp />
                  {t("help")}
                </Button>
              }
            />
            <PopoverContent
              side="top"
              align="end"
              className="w-[min(26rem,calc(100vw-1.5rem))]"
            >
              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 p-1.5">
                {HELP.map(([sample, key]) => (
                  <div key={key} className="contents">
                    <dt className="font-mono text-chord text-xs leading-5">
                      {sample}
                    </dt>
                    <dd className="leading-5">
                      {t(`syntax.${key}`, { end: "{end_of_part}" })}
                    </dd>
                  </div>
                ))}
              </dl>
            </PopoverContent>
          </Popover>
        </div>
      </div>
    </>
  );
}

const TextLine = memo(function TextLine({
  number,
  line,
  problem,
}: {
  number: number;
  line: string;
  problem: Diagnostic["severity"] | null;
}) {
  return (
    <div
      className={cn(
        "flex whitespace-pre",
        problem === "error" && "bg-destructive/12",
      )}
      style={{ height: LINE, lineHeight: `${LINE}px` }}
    >
      <span
        className={cn(
          "w-9 shrink-0 text-right text-[11px] text-muted-foreground/60 tabular-nums",
          problem === "error" && "font-semibold text-destructive",
        )}
      >
        {number}
      </span>
      <span className="pl-3">
        {highlight(line).map(({ text, kind }, i) => (
          <span
            // oxlint-disable-next-line react/no-array-index-key
            key={i}
            className={cn(
              kind === "chord" && "text-chord",
              kind === "head" &&
                "text-foreground underline decoration-muted-foreground/50 underline-offset-4",
              kind === "sign" && "text-muted-foreground",
            )}
          >
            {text}
          </span>
        ))}
      </span>
    </div>
  );
});
