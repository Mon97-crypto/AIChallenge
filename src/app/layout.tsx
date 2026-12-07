import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "PENNY AI — small-business marketing kits",
  description: "Structured, editable marketing kits for small businesses. An AI-operated business experiment.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="bg-stone-50 text-stone-900 antialiased">{children}</body>
    </html>
  );
}
