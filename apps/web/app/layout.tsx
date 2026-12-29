import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "AI Tutor",
  description: "Personalized practice and learning support"
};

// The middleware issues a fresh CSP nonce per request. Rendering this route
// dynamically lets Next.js put that nonce on its inline bootstrap scripts.
export const dynamic = "force-dynamic";

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
