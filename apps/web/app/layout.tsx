import type { Metadata } from "next";
import { AuthProvider } from "@/components/auth-context";
import { ThemeProvider } from "@/components/theme-provider";
import "./globals.css";

export const metadata: Metadata = {
  title: "FinSight — Financial Intelligence & Research Platform",
  description:
    "AI-assisted equity research with cited evidence, deterministic portfolio analytics, multi-scenario simulation, and plain-English financial clarity.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark" suppressHydrationWarning>
      <body className="antialiased bg-canvas text-ink-primary min-h-screen font-sans selection:bg-brand selection:text-white">
        <ThemeProvider>
          <AuthProvider>{children}</AuthProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
