import type { Metadata } from "next";
import "./globals.css";
import "./responsive.css";

export const metadata: Metadata = { title: "DailyBet — Paris virtuels", description: "Le football, les pronostics, les coins." };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="fr"><body>{children}</body></html>;
}
