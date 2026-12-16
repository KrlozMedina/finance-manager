
import type { Metadata } from "next";
import { ThemeProvider } from "@/contexts/ThemeProvider";

import "./globals.scss";
import "@/styles/normalize.scss";

export const metadata: Metadata = {
  title: {
    default: "Finance Manager",
    template: "%s | Finance Manager",
  },
  description:
    "Sistema de gestión y administración financiera personal.",
};

interface RootLayoutProps {
  children: React.ReactNode;
}

const themeScript = `
  (function () {
    try {
      const savedTheme = localStorage.getItem("fm-theme");

      const systemDark = window.matchMedia(
        "(prefers-color-scheme: dark)"
      ).matches;

      const theme =
        savedTheme === "light" || savedTheme === "dark"
          ? savedTheme
          : systemDark
            ? "dark"
            : "light";

      document.documentElement.dataset.theme = theme;
      document.documentElement.style.colorScheme = theme;
    } catch {
      document.documentElement.dataset.theme = "light";
      document.documentElement.style.colorScheme = "light";
    }
  })();
`;

export default function RootLayout({
  children,
}: Readonly<RootLayoutProps>) {
  return (
    <html lang="es" suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: themeScript,
          }}
        />
      </head>

      <body>
        <ThemeProvider>{children}</ThemeProvider>
      </body>
    </html>
  );
}
