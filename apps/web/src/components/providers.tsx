"use client";

import { QueryClientProvider } from "@tanstack/react-query";
import { MotionConfig } from "motion/react";
import { ThemeProvider } from "next-themes";
import { useState } from "react";

import { ToastProvider } from "@/components/toast";
import { TooltipProvider } from "@/components/ui/tooltip";
import { PaletteSync } from "@/features/appearance/palette-sync";
import { AuthSheetProvider } from "@/features/auth/auth-sheet";
import { NativeAuthLinks } from "@/features/auth/native-auth-links";
import { PasskeyOffer } from "@/features/auth/passkey-offer";
import { OfflineSync } from "@/features/library/offline-sync";
import { isCapacitor } from "@/features/song/links";
import { makeQueryClient, makeTRPCClient, TRPCProvider } from "@/lib/trpc";
import { ServiceWorker } from "@/service-worker/register";

export function Providers({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(makeQueryClient);
  const [trpcClient] = useState(makeTRPCClient);

  return (
    <ThemeProvider
      attribute="class"
      defaultTheme="system"
      enableSystem
      disableTransitionOnChange
    >
      <MotionConfig reducedMotion="user">
        <QueryClientProvider client={queryClient}>
          <TRPCProvider trpcClient={trpcClient} queryClient={queryClient}>
            <TooltipProvider>
              <AuthSheetProvider>
                <ToastProvider>
                  <PaletteSync />
                  <OfflineSync />
                  <PasskeyOffer />
                  {isCapacitor ? <NativeAuthLinks /> : <ServiceWorker />}
                  {children}
                </ToastProvider>
              </AuthSheetProvider>
            </TooltipProvider>
          </TRPCProvider>
        </QueryClientProvider>
      </MotionConfig>
    </ThemeProvider>
  );
}
