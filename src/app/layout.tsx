import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = { title: "Contract Tripwire" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <p>Demo data. Invented companies. Not legal advice.</p>
        {children}
      </body>
    </html>
  );
}
