import { ChevronLeft } from "lucide-react";
import { useTranslations } from "next-intl";

import { PageTitle, SectionTitle } from "@/components/headings";
import { Button } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/utils";

export const CARD = "rounded-2xl border border-border bg-surface";

/** A page under the profile: the way back, the title, the content. */
export function ProfilePage({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  const t = useTranslations("profile");
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 pt-3 pb-6 md:gap-8 md:px-8 md:pt-6">
      <div className="flex flex-col items-start gap-5">
        <Button
          variant="secondary"
          className="pl-3"
          nativeButton={false}
          render={<Link href="/profile" />}
        >
          <ChevronLeft />
          {t("title")}
        </Button>
        <PageTitle>{title}</PageTitle>
      </div>
      {children}
    </div>
  );
}

export function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="flex flex-col gap-3">
      <SectionTitle>{title}</SectionTitle>
      {children}
    </section>
  );
}

/** A card of rows with a line between them. */
export function Rows({ children }: { children: React.ReactNode }) {
  return (
    <ul className={cn(CARD, "flex flex-col divide-y divide-border")}>
      {children}
    </ul>
  );
}

/** What it is on the left, what can be done with it on the right. */
export function Row({
  icon,
  title,
  note,
  children,
}: {
  icon: React.ReactNode;
  title: string;
  note?: string;
  children?: React.ReactNode;
}) {
  return (
    <li className="flex min-h-16 items-center gap-3 px-3 py-2.5 md:px-4">
      <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-surface-2 [&_svg]:size-5">
        {icon}
      </span>
      {/* The action goes under the text when they do not fit side by side. */}
      <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-2">
        <span className="flex min-w-0 flex-auto flex-col">
          <span className="wrap-anywhere font-medium leading-snug">
            {title}
          </span>
          {note && (
            <span className="text-muted-foreground text-xs">{note}</span>
          )}
        </span>
        {children}
      </span>
    </li>
  );
}
