import { GeistSans } from "geist/font/sans";
import { ThemeProvider } from "next-themes";

import { LocaleRedirect } from "@/components/locale-redirect";
import { PALETTE_SCRIPT } from "@/features/appearance/palette";

/** Blank until the redirect, but already in the visitor's colours, so nothing flashes. */
export default function RootPage() {
  return (
    <html lang="ru" className={GeistSans.variable} suppressHydrationWarning>
      <body>
        <script
          // eslint-disable-next-line react/no-danger
          dangerouslySetInnerHTML={{ __html: PALETTE_SCRIPT }}
        />
        <ThemeProvider attribute="class" defaultTheme="system" enableSystem>
          <LocaleRedirect />
        </ThemeProvider>
      </body>
    </html>
  );
}
