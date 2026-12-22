import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Collections",
  description: "Dan's collections: Spode Christmas Tree, Funko Pop!, and bourbon — what's in the collection, what's still to find, and the wishlist.",
  appleWebApp: { capable: true, title: "Collections", statusBarStyle: "default" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#1f4d33" },
    { media: "(prefers-color-scheme: dark)", color: "#0f2419" },
  ],
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const isDev = process.env.JARVIS_ENV === "dev";
  return (
    <html lang="en">
      <body>
        {isDev && <div className="env-banner">Development · this is the dev site</div>}
        {children}
      </body>
    </html>
  );
}
