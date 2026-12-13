import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Let's Learn — Interactive Video Language Learning",
  description:
    "Learn English, Chinese, and Japanese through your own videos and SRT subtitles with Gemini-powered interactive highlights, contextual meanings, TTS, and flashcards.",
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
