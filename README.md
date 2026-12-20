# Let's Learn — Interactive Video Language Learning App

[![Next.js](https://img.shields.io/badge/Next.js-15-000000?logo=nextdotjs&logoColor=white)](https://nextjs.org/)
[![React](https://img.shields.io/badge/React-19-149ECA?logo=react&logoColor=white)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.7-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-v4-06B6D4?logo=tailwindcss&logoColor=white)](https://tailwindcss.com/)
[![Gemini API](https://img.shields.io/badge/Gemini_API-@google%2Fgenai-E11D48?logo=google&logoColor=white)](https://ai.google.dev/)
[![Chrome Extension](https://img.shields.io/badge/Extension-Manifest_V3-38BDF8?logo=googlechrome&logoColor=white)](./extension)
[![License: GPL v3](https://img.shields.io/badge/License-GPLv3-blue.svg)](./LICENSE)

Turn any **YouTube video** or **local video + `.srt` subtitle file** into an interactive language-immersion workspace. Learn **English, Chinese (`中文`), and Japanese (`日本語`)** with **Gemini-powered contextual highlights**, optional **Burmese (`မြန်မာ`)** bilingual explanations, pronunciation TTS, synced transcripts, and keyboard-driven flashcard & quiz sprints — all styled in the **Sakura Cinema** dark theme.

---

## Table of Contents

- [Key Features](#key-features)
- [How It Works](#how-it-works)
- [Quick Start](#quick-start)
- [YouTube Companion Extension (Chrome / Edge)](#youtube-companion-extension-chrome--edge)
- [Keyboard Shortcuts](#keyboard-shortcuts)
- [AI Pipeline, Retry Rules & Caching](#ai-pipeline-retry-rules--caching)
- [Project Structure](#project-structure)
- [Privacy & Security](#privacy--security)
- [Scripts & Testing](#scripts--testing)
- [License](#license)

---

## Key Features

### Dual Video Sources (Zero Video Uploads)
- **YouTube Mode + Companion Extension:** Grab YouTube captions (manual or auto-generated) directly from your own Chrome/Edge browser session — avoiding datacenter IP blocks and `timedtext` PoToken (`pot`) failures — and watch inside the official YouTube IFrame Player with a docked interactive subtitle bar.
- **Local Video + `.srt` Mode:** Drag and drop `.mp4`, `.webm`, `.mov`, or `.mkv` files alongside `.srt` subtitles. Videos play 100% locally via `URL.createObjectURL()` with zero server bandwidth or storage costs.
- **1-Click Resume from Cache:** Both YouTube sessions and local videos (up to `500 MB`) are cached in `IndexedDB` along with your last playback timestamp (`lastTimeMs`), so clicking a cached card on the home screen reopens right where you left off with zero Gemini calls.

### CEFR-Calibrated Gemini Analysis (BYOK)
- **Strict Inclusive-and-Above CEFR Filtering (`A1`–`C2`):** Choose your minimum level (e.g., `B2` strictly keeps only `B2`, `C1`, and `C2` terms, with HSK and JLPT equivalents shown for Chinese and Japanese). Your chosen level is persisted across browser refreshes.
- **Words vs. Idioms & Phrasal Verbs:** Visually separates vocabulary words (`#38BDF8` sky) from idioms, phrasal verbs, chengyu, and multi-word expressions (`#FB7185` rose-coral).
- **Multi-Layer Duplicate Filtering:** Prevents duplicate word entries within chunks, across chunks (passing `knownLemmas` to Gemini), and across sessions, while merging inflections (e.g., *cut corners* / *cutting corners*) into one clean entry.
- **Optional Burmese (`မြန်မာ`) Second Language:** Toggle Burmese on in Settings, Setup, or the Chrome extension popup to receive context-adapted Burmese meanings, example translations, flashcards, exports, and toggleable Burmese dual subtitles (including on English videos).
- **Selectable Gemini Model:** Defaults to **`gemini-3.5-flash-lite`** with presets (`gemini-3.8-flash`, `gemini-3.1-flash-lite`) or any custom Gemini model ID, plus a **"Test Key & Model"** verification button.

### Interactive Subtitle Workspace
- **Click Any Word (`Intl.Segmenter`):** Click highlighted words/idioms for instant breakdowns, or click *any* unhighlighted word (accurately segmented for English, Chinese, and Japanese without spaces) for on-demand contextual AI lookup.
- **Smart Dual Subtitles:** Toggleable English translations for Chinese & Japanese videos, plus Burmese translations when enabled — with an optional **Blur until hover** mode for active listening practice.
- **Pronunciation Audio (TTS):** Built-in Web Speech API playback (`en-US`, `zh-CN`, `ja-JP`) at **Normal (`1x`)** and **Slow (`0.75x`)** speeds for both headwords and example sentences.
- **Player Controls:** Auto-pause on word click, playback speed (`0.5x`–`1.5x`), subtitle timing offset (`±0.5s`), subtitle font sizing (`S`/`M`/`L`), cue replay, and synced searchable transcript.

### Flashcards, Quiz Sprints & Exports
- **Fast Keyboard-Driven Review:** Flip, rate, listen (`1x`/`0.75x`), bookmark, delete, and **Undo (`Z`)** (including restoring accidentally deleted cards back into `IndexedDB`).
- **Bite-Sized Sprints & Filters:** Slice long 100+ card videos into `10`, `20`, `30`, or `All` card sprints, filter by **All / Words / Idioms**, shuffle anytime from the toolbar, step with **Prev / Skip**, and resume right where you left off if you close the modal.
- **Export Anywhere:** Export your saved deck to **UTF-8 CSV** (with spreadsheet formula neutralization) or **Anki TSV** (with HTML-escaped Front / Back / Tags fields).

---

## How It Works

```mermaid
flowchart LR
  A["YouTube Tab + MV3 Extension"] -->|"Live pot-token captions"| B["Next.js App (Sakura Cinema UI)"]
  C["Local Video + .SRT File"] -->|"URL.createObjectURL() (local)"| B
  B -->|"Check SHA-256 cache key"| D[("IndexedDB Cache")]
  B -->|"Chunked cues (40/batch) + BYOK header"| E["/api/analyze & /api/lookup"]
  E -->|"Structured responseSchema"| F["Gemini API"]
  F -->|"Vocab, Idioms, Readings & Translations"| B
  B -->|"Persist chunks, video blob & resume time"| D
```

---

## Quick Start

### Prerequisites
- **Node.js 20+** and **npm**
- A **Gemini API key** from [Google AI Studio](https://aistudio.google.com/apikey)

### Installation & Local Development

```bash
git clone https://github.com/Purebloodhuman/lets-learn.git
cd lets-learn
npm install
npm run dev
```

Open **http://localhost:3000** (or run on port `3005` to match the extension's default URL):

```bash
npx next dev -p 3005
```

1. Click **Set Gemini API Key** in the top-right header.
2. Paste your Gemini API key, pick your model (default: `gemini-3.5-flash-lite`), optionally enable **Burmese (`မြန်မာ`)**, and click **Test Key & Model** → **Save Settings**.
3. Drop a local video + `.srt` file — or use the **YouTube Companion Extension** below!

---

## YouTube Companion Extension (Chrome / Edge)

YouTube blocks most server-side caption fetches from cloud/datacenter IPs and enforces live Proof-of-Origin tokens (`pot`) on `/api/timedtext`. The bundled Manifest V3 extension inside [`extension/`](./extension) solves this by capturing captions directly inside your own browser session.

### Install (15 seconds)
1. Open `chrome://extensions` (or `edge://extensions`).
2. Enable **Developer mode** (top right).
3. Click **Load unpacked** and select the `extension/` folder from this repository.
4. Refresh any open YouTube video tab once (`F5`).

### Usage
- Open any YouTube video with **English, Chinese, or Japanese** captions (manual or auto-generated).
- Click the rose **Let's Learn** button injected below the video, **or** click the extension icon in your toolbar to pick:
  - Specific caption track (manual tracks prioritized over auto-generated)
  - Minimum CEFR level (`A1`–`C2`)
  - Optional **+ Burmese (`မြန်မာ`) Meaning** toggle
  - Your **Let's Learn App URL** (defaults to `http://localhost:3005`)
- The extension captures the video's timed captions (merging choppy auto-caption fragments into readable lines) and opens your Let's Learn workspace automatically.

---

## Keyboard Shortcuts

### Video Workspace
| Key | Action |
| :--- | :--- |
| `Space` | Play / Pause video |
| `R` | Replay current subtitle line |
| `←` / `→` | Jump to previous / next subtitle line |
| `D` | Toggle dual subtitles (for `zh`/`ja` or when Burmese is enabled) |

*(Workspace shortcuts are automatically disabled while typing in search/inputs or when a modal is open.)*

### Flashcard & Quiz Review Modal
| Key | Action |
| :--- | :--- |
| `Space` / `Enter` | Flip flashcard (or advance to Next Question in Quiz) |
| `←` / `1` | Rate **Needs Practice** (Flashcards) |
| `→` / `2` | Rate **Got It** (Flashcards) |
| `1` – `4` | Pick multiple-choice answer (Quiz) |
| `A` / `S` | Play pronunciation audio at `1x` / `0.75x` slow speed |
| `B` | Bookmark / unbookmark card to **Saved Deck** |
| `Delete` / `Backspace` | Delete unwanted card |
| `Z` / `Ctrl+Z` | **Undo** last rating or restore deleted card |
| `[` / `]` | Previous card / Skip card |
| `Esc` | Close review modal (resumes at your exact card when reopened) |

---

## AI Pipeline, Retry Rules & Caching

- **Progressive Chunking:** Subtitle files are split into chunks of `40` cues. Chunk 1 finishes immediately so interactive highlights appear within seconds while remaining chunks run in the background (max 2 concurrent workers).
- **Resilient Retries ([`src/lib/retry.ts`](./src/lib/retry.ts)):**
  - **Auto-retry with exponential backoff + jitter:** `429` (respects `Retry-After` and throttles concurrency from `2` → `1`), `5xx`, network errors, timeouts (`30s` chunk / `15s` lookup), and malformed JSON.
  - **Automatic truncation split:** If Gemini returns `finishReason: "MAX_TOKENS"`, the chunk is split in half and retried cleanly.
  - **Fail fast (no wasted retries):** `400`, `401`, `403`, and `404` (invalid API key or model ID) surface an immediate actionable banner.
  - **Isolated chunk recovery:** Failed chunks never block playback and can be retried individually via **Retry Failed Chunks**.
- **IndexedDB Stores ([`src/lib/db.ts`](./src/lib/db.ts)):**
  - `analyses` — Keyed by SHA-256 of `(srtHash + sourceLang + cefrLevel + modelName + includeBurmese)`; stores cues, vocabulary, English & Burmese translations, and `lastTimeMs`.
  - `videoBlobs` — Stores local video files (up to `500 MB`) separately for instant 1-click resume.
  - `savedVocab` — Persistent personal deck with mastery & review stats.

---

## Project Structure

```text
lets-learn/
├── extension/                       # Manifest V3 Chrome/Edge Companion Extension
│   ├── manifest.json                # MV3 config (YouTube MAIN world + app bridge)
│   ├── youtube-main.js              # Passive /api/timedtext + live pot token capture
│   ├── youtube-content.js           # Inline "Let's Learn" button & popup relay
│   ├── background.js                # Session storage handoff service worker
│   ├── app-bridge.js                # Origin-scoped postMessage bridge to web app
│   ├── popup.html / popup.js        # Track, CEFR, Burmese & App URL selector UI
│   └── icons/                       # Extension PNG icons (16/48/128)
├── src/
│   ├── app/
│   │   ├── page.tsx                 # Main app shell, session routing & extension listener
│   │   ├── layout.tsx / globals.css # Sakura Cinema dark theme & Myanmar font rules
│   │   └── api/
│   │       ├── validate-key/        # POST: Validate BYOK Gemini key + model ID
│   │       ├── analyze/             # POST: Chunked structured vocab + translations
│   │       └── lookup/              # POST: On-demand single word contextual lookup
│   ├── components/
│   │   ├── UploadSetup.tsx          # YouTube & Local setup, CEFR/Burmese & cached cards
│   │   ├── VideoWorkspace.tsx       # Split-screen workspace, hotkeys & status bar
│   │   ├── VideoPlayer.tsx          # Local HTML5 video player & controls
│   │   ├── YouTubePlayer.tsx        # Official YT.Player + docked subtitle overlay
│   │   ├── SubtitleOverlay.tsx      # Highlighted + Intl.Segmenter clickable subtitles
│   │   ├── WordDetailCard.tsx       # Contextual meaning, Burmese, reading & TTS
│   │   ├── TranscriptTab.tsx        # Memoized synced searchable transcript
│   │   ├── SavedVocabTab.tsx        # Saved deck manager + CSV / Anki TSV export
│   │   ├── ReviewModal.tsx          # Flashcard & Quiz sprints, shortcuts & undo
│   │   └── ApiKeyModal.tsx          # BYOK API key, model picker & Burmese toggle
│   ├── hooks/
│   │   ├── useAnalysisQueue.ts      # Chunk queue, retry/split logic & IndexedDB cache
│   │   └── useSavedVocab.ts         # Reactive saved deck CRUD & undo restore
│   └── lib/
│       ├── types.ts                 # Core interfaces, CEFR & lemma normalization
│       ├── srt.ts                   # SRT parser, overlap clamping, language detector & SHA-256
│       ├── youtube.ts               # URL/ID parser & json3 caption parser
│       ├── tokenizer.ts             # Longest-match highlight spans + cached Intl.Segmenter
│       ├── gemini.ts                # @google/genai structured schemas & strict CEFR+ filter
│       ├── retry.ts                 # Error classifier & exponential backoff + jitter
│       ├── db.ts                    # IndexedDB wrapper (analyses, videoBlobs, savedVocab)
│       ├── tts.ts                   # Web Speech API pronunciation helper
│       ├── export.ts                # Safe CSV & HTML-escaped Anki TSV exporters
│       ├── settings.ts              # localStorage persistence
│       └── __tests__/core.test.ts   # Unit & regression test suite
├── plan.md                          # Original architecture & design roadmap
└── package.json
```

---

## Privacy & Security

- **Local-First Architecture:** No user accounts, tracking, or external database. All cached analyses, saved vocabulary, and local video blobs remain inside your browser's `IndexedDB`.
- **BYOK API Key Safety:** Your Gemini API key is stored only in `localStorage` and forwarded per request via the `x-gemini-api-key` header to Next.js API routes — never logged or stored server-side.
- **Safe Exports & Messaging:** Anki TSV exports escape all HTML entities (`&`, `<`, `>`, `"`, `'`), CSV exports neutralize spreadsheet formula prefixes (`=`, `+`, `-`, `@`), and the extension bridge strictly restricts `postMessage` to your configured App URL origin.

---

## Scripts & Testing

```bash
# Run unit & regression tests (12 tests covering SRT, tokenization, CEFR+, dedupe, retry, YouTube & escaping)
npm test

# Type-check TypeScript
npx tsc --noEmit

# Build for production
npm run build

# Start production server
npm start
```

---

## License

This project is licensed under the **GNU General Public License v3.0 (GPL-3.0)** — see the [LICENSE](./LICENSE) file for full details.

You are free to use, study, share, and modify this software, provided that any distributed modifications or derivative works are also released under GPL-3.0.
