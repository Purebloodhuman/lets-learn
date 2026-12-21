import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Let's Learn — Interactive Video Language Learning",
  description:
    "Learn English, Mandarin Chinese, and Japanese from YouTube or local videos with Gemini-powered CEFR+ subtitle highlights, drag-select translation, optional Burmese mode, TTS, and flashcards.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <body className="min-h-screen bg-[var(--bg)] text-[var(--text)] antialiased selection:bg-[#E11D48]/30 selection:text-white">
        {children}
      </body>
    </html>
  );
}
