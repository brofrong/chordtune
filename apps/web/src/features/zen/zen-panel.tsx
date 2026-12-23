"use client";

import type { ZenModeId } from "@chordtune/chord-sheet";
import { SkipBack } from "lucide-react";
import { useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

/** Before the start and on pause, under the whole text: how chords look and where to start. */
export function ZenPanel({
  mode,
  onModeChange,
  onFromStart,
}: {
  mode: ZenModeId;
  onModeChange: (mode: ZenModeId) => void;
  onFromStart: () => void;
}) {
  const t = useTranslations("zen");
  return (
    <div className="flex shrink-0 flex-wrap items-center justify-center gap-2 border-border border-t px-(--pad) pt-2">
      <p className="w-full text-center text-muted-foreground text-xs low:w-auto low:flex-1">
        {t("pickStart")}
      </p>
      <ToggleGroup
        variant="outline"
        spacing={0}
        aria-label={t("view")}
        value={[mode]}
        onValueChange={(value) => {
          if (value[0] === "inline" || value[0] === "strip") {
            onModeChange(value[0]);
          }
        }}
      >
        <ToggleGroupItem value="inline" className="px-3">
          {t("viewInline")}
        </ToggleGroupItem>
        <ToggleGroupItem value="strip" className="px-3">
          {t("viewStrip")}
        </ToggleGroupItem>
      </ToggleGroup>
      <Button variant="ghost" onClick={onFromStart}>
        <SkipBack />
        {t("fromStart")}
      </Button>
    </div>
  );
}
