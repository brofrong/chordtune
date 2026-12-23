"use client";

import { useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";

/** Asked when the editor is closed with edits that are not on the site yet. */
export function LeaveSheet({
  open,
  onOpenChange,
  onSave,
  onKeep,
  onDrop,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSave: () => void;
  onKeep: () => void;
  onDrop: () => void;
}) {
  const t = useTranslations("editor");
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className="mx-auto max-w-md">
        <SheetHeader>
          <SheetTitle>{t("leave.title")}</SheetTitle>
        </SheetHeader>
        <div className="flex flex-col gap-2 p-4 pt-0 pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
          <Button size="lg" className="h-12" onClick={onSave}>
            {t("save")}
          </Button>
          <Button size="lg" variant="ghost" className="h-12" onClick={onKeep}>
            {t("leave.keep")}
          </Button>
          <Button
            size="lg"
            variant="ghost"
            className="h-12 text-destructive"
            onClick={onDrop}
          >
            {t("leave.drop")}
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}
