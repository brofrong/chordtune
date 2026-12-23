"use client";

import { ChevronLeft } from "lucide-react";

import { Button } from "@/components/ui/button";
import { useRouter } from "@/i18n/navigation";

/** Back to where the reader came from, or to `fallback` when the page was opened by a link. */
export function BackButton({
  label,
  fallback,
}: {
  label: string;
  fallback: string;
}) {
  const router = useRouter();
  return (
    <Button
      variant="secondary"
      size="icon"
      aria-label={label}
      onClick={() =>
        window.history.length > 1 ? router.back() : router.push(fallback)
      }
    >
      <ChevronLeft />
    </Button>
  );
}
