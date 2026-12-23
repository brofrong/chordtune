"use client";

import { LogOut, Settings2, UserRound } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { LocaleSwitcher } from "@/components/locale-switcher";
import { ThemeSwitcher } from "@/components/theme-switcher";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Separator } from "@/components/ui/separator";
import { PaletteDots } from "@/features/appearance/palette-picker";
import { Avatar } from "@/features/profile/avatar";
import { Link } from "@/i18n/navigation";

import { useAuthSheet } from "./auth-sheet";
import { isPlaceholderEmail } from "./placeholder-email";
import { useSession, useSignOut } from "./use-session";

export function AccountButton() {
  const t = useTranslations("auth");
  const tApp = useTranslations("app");
  const session = useSession();
  const openAuth = useAuthSheet();
  const signOut = useSignOut();
  const user = session.data?.user;
  const [open, setOpen] = useState(false);

  if (session.isPending) {
    return <div className="size-10" />;
  }
  if (!user) {
    return (
      <span className="flex items-center gap-2">
        <Popover>
          <PopoverTrigger
            render={
              <Button
                variant="secondary"
                size="icon"
                aria-label={tApp("settings")}
              />
            }
          >
            <Settings2 />
          </PopoverTrigger>
          <PopoverContent align="end" className="gap-1 p-2">
            <PopoverTitle className="px-3 pt-2">
              {tApp("settings")}
            </PopoverTitle>
            <Appearance />
          </PopoverContent>
        </Popover>
        <Button variant="secondary" onClick={() => openAuth()}>
          {t("signIn")}
        </Button>
      </span>
    );
  }
  const close = () => setOpen(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            variant="secondary"
            size="icon"
            className="bg-clip-border"
            aria-label={t("account")}
          />
        }
      >
        <Avatar
          name={user.name}
          image={user.image}
          className="size-10 text-[13px]"
        />
      </PopoverTrigger>
      <PopoverContent align="end" className="gap-1.5 p-2">
        <div className="flex flex-col gap-0.5 px-3 pt-2 pb-1">
          <span className="truncate font-medium">{user.name}</span>
          {!isPlaceholderEmail(user.email) && (
            <span className="truncate text-muted-foreground text-xs">
              {user.email}
            </span>
          )}
        </div>
        <Button
          variant="ghost"
          className={MENU_ITEM}
          nativeButton={false}
          render={<Link href="/profile" onClick={close} />}
        >
          <UserRound />
          {t("profile")}
        </Button>
        <Separator />
        <Appearance />
        <Separator />
        <Button variant="ghost" className={MENU_ITEM} onClick={signOut}>
          <LogOut />
          {t("signOut")}
        </Button>
      </PopoverContent>
    </Popover>
  );
}

// Everything in the menu starts at the same line, 12px in.
const MENU_ITEM = "justify-start gap-3 rounded-xl px-3";

/** Colours, theme and language, for guests and signed-in users alike. */
function Appearance() {
  return (
    <div className="flex flex-col gap-3 px-3 py-2">
      <PaletteDots />
      <ThemeSwitcher className="w-full" />
      <LocaleSwitcher className="w-full" />
    </div>
  );
}
