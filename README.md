# Let's Learn — Video Language Learning App

Learn **English, Chinese, and Japanese** through your own local videos and `.srt` subtitles, powered by your own **Gemini API key (BYOK)** and styled in the **Sakura Cinema** dark theme.

## Features
- **YouTube Companion Extension (Chrome/Edge):** Load the bundled `extension/` folder unpacked to grab YouTube captions directly from your browser session (zero server scraping / zero datacenter IP blocks) and play via the official YouTube IFrame Player with interactive subtitles.
- **Local Zero-Upload Playback:** Load `.mp4`, `.webm`, `.mov`, or `.mkv` files locally in the browser with custom interactive subtitle overlays.
- **CEFR-Calibrated Gemini Analysis (`A1`–`C2`):** Highlights vocabulary words (`#38BDF8` sky) and idioms / phrasal verbs (`#FB7185` rose) with contextual English meanings, readings (`IPA`, `Pinyin`, `Furigana + Romaji`), usage notes, and example sentences.
- **Selectable Gemini Model:** Defaults to `gemini-3.5-flash-lite` with preset switching and custom model ID support.
- **Smart Dual Subtitles:** Toggleable English translation (with optional blur-until-hover) for Chinese and Japanese videos; skipped automatically for English videos.
- **On-Demand Lookup:** Click any non-highlighted word (segmented via `Intl.Segmenter` for `en`/`zh`/`ja`) for instant contextual AI lookup.
- **Built-in Retry & Resilience:** Exponential backoff + jitter, `Retry-After` support, automatic chunk splitting on `MAX_TOKENS`, `429` throttling, fail-fast on invalid key/model, and manual retry for failed chunks.
- **Audio, Caching & Retention:** Web Speech API TTS (`1x` / `0.75x`), `IndexedDB` analysis caching, synced searchable transcript, saved vocabulary deck with CSV & Anki TSV export, and Flashcard + Multiple-Choice Quiz review mode.

## Getting Started

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000), click **Set Gemini API Key** to enter your key (from Google AI Studio), pick a video + `.srt` file, and start learning!

## Tests & Build

```bash
npm test
npm run build
```
