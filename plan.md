# Project Plan: Video Language Learning App

## 1. Product Overview

A local-first web application that helps users learn **English, Chinese, and Japanese** by watching their own videos with `.srt` subtitles. Powered by the user's own **Gemini API key (BYOK)**, the app analyzes subtitle lines based on the user's selected **CEFR difficulty level (`A1`–`C2`)**, highlights key words, idioms, and phrasal verbs directly in the video subtitles, displays optional dual subtitles, and provides an interactive side panel for contextual English explanations, audio pronunciation, vocabulary saving, and post-watch flashcard/quiz review.

### Core User Flow
1. **Setup & Import**:
   - User enters their Gemini API key once and picks their **Gemini model** (defaults to **`gemini-3.5-flash-lite`**, with presets or any custom model ID; stored locally in browser `localStorage`, with a quick "Test Key & Model" check).
   - User drops/selects a local video file (`.mp4`, `.webm`, `.mkv`) and matching `.srt` subtitle file.
   - User picks the **video language** (`English`, `Chinese`, or `Japanese`) and **difficulty level** (`A1` Beginner through `C2` Mastery).
2. **Chunked Gemini Analysis (with Local Caching & Retry)**:
   - The app hashes the `.srt` + language + CEFR level + model name and checks `IndexedDB` first for an instant cache hit.
   - On cache miss, the app splits cues into chunks (~40–50 cues each) and sends them to `/api/analyze`.
   - Gemini returns:
     - **Dual-subtitle line translations** (natural English translation for Chinese and Japanese videos only; skipped for English videos to save tokens and latency).
     - **Difficulty-matched vocabulary, idioms, and phrasal verbs** mapped to exact cue IDs and surface forms, with English contextual meanings, readings (`IPA` / `Pinyin` / `Furigana + Romaji`), usage notes, and example sentences.
   - Chunk 1 completes quickly so playback & highlighting begin right away while remaining chunks analyze in the background.
3. **Interactive Video Watching**:
   - Local HTML5 video player (zero video upload) with a custom interactive subtitle overlay.
   - Highlighted words/phrases are visually styled and clickable; **non-highlighted words are also clickable** (tokenized via `Intl.Segmenter` for accurate English, Chinese, and Japanese word boundaries) to trigger an on-demand `/api/lookup` call.
   - Clicking a word optionally **auto-pauses** the video and displays its breakdown in the side panel, complete with **Text-to-Speech (TTS)** pronunciation playback.
4. **Review & Retention**:
   - Users can browse the **Synced Transcript**, bookmark words to **Saved Vocabulary** (with **CSV / Anki export**), and launch the **Flashcard & Quiz Review** mode to test themselves on words from the video or their saved deck.

---

## 2. Finalized Decisions & Tech Stack

| Area | Decision | Details |
| :--- | :--- | :--- |
| **Framework** | **Next.js (App Router, TypeScript)** | Unified frontend + API proxy routes (`/api/analyze`, `/api/lookup`, `/api/validate-key`). |
| **Styling & Theme** | **Tailwind CSS — Sakura Cinema (Dark)** | Obsidian-plum dark canvas (`#100D16`), card (`#1A1525`), elevated (`#251E35`), border (`#342A4A`), rose primary (`#E11D48`), sky vocab highlight (`#38BDF8`), rose-coral idiom highlight (`#FB7185`), emerald saved (`#4ADE80`). |
| **AI SDK & Model** | **`@google/genai` (User-Selectable Model)** | Default: **`gemini-3.5-flash-lite`**. Users can switch via preset dropdown (e.g., `gemini-3.5-flash-lite`, `gemini-3.8-flash`, `gemini-3.1-flash-lite`) or type any custom Gemini model ID. Uses structured JSON output (`responseSchema`). |
| **API Key & Model Settings** | **BYOK (Bring Your Own Key)** | Key & selected model name stored only in browser `localStorage`; sent via `x-gemini-api-key` header and request payload per call; never stored or logged on the server. |
| **Video Languages (v1)** | **English (`en`), Chinese (`zh`), Japanese (`ja`)** | All explanations, meanings, and translations are generated in **English**. |
| **Difficulty Scale** | **CEFR `A1`–`C2` with friendly labels** | `A1 Beginner`, `A2 Elementary`, `B1 Intermediate`, `B2 Upper-Intermediate`, `C1 Advanced`, `C2 Mastery` (with subtle HSK/JLPT guide hints for `zh`/`ja`). |
| **Word Tokenization** | **Match + `Intl.Segmenter`** | Longest-match highlighting for Gemini `surfaceForm` terms (including idioms/phrasal verbs), plus `Intl.Segmenter(lang, { granularity: 'word' })` so non-highlighted `en`/`zh`/`ja` words remain individually clickable. |
| **Audio Pronunciation** | **Web Speech API (`speechSynthesis`)** | Zero-cost, instant TTS for `en-US`, `zh-CN`, and `ja-JP` with Normal (`1.0x`) and Slow (`0.75x`) buttons. |
| **Local Persistence** | **`IndexedDB` (via `idb`) + `localStorage`** | `IndexedDB` stores cached SRT analyses & saved vocabulary deck; `localStorage` stores API key & player preferences. |

---

## 3. Data Models & Gemini Schemas

### A. Parsed Subtitle Cue
```ts
export type SourceLanguage = "en" | "zh" | "ja";
export type CefrLevel = "A1" | "A2" | "B1" | "B2" | "C1" | "C2";

export interface SubtitleCue {
  id: number;
  startMs: number;
  endMs: number;
  text: string;
}
```

### B. Gemini Chunk Analysis Output (`/api/analyze`)
Returned per chunk using Gemini structured JSON (`responseSchema`):
```ts
export interface CueTranslation {
  cueId: number;
  englishTranslation: string; // Natural English translation (only generated for zh / ja videos)
}

export interface VocabEntry {
  id: string;                 // Deterministic key: `${lemma.toLowerCase()}::${cueIds[0]}`
  cueIds: number[];           // Cue IDs where this exact term appears
  surfaceForm: string;        // Exact substring in the subtitle (e.g. "gave up", "忍不住", "気にする")
  lemma: string;              // Dictionary/base form (e.g. "give up", "忍不住", "気にする")
  reading: string;            // IPA (en), Pinyin with tone marks (zh), Hiragana + Romaji (ja)
  partOfSpeech: string;       // e.g. "phrasal verb", "idiom", "noun", "verb", "expression"
  cefrLevel: CefrLevel;       // Estimated difficulty level
  contextualMeaning: string;  // Clear English meaning in this specific scene
  literalMeaning?: string;    // Useful for idioms, Chinese chengyu, or Japanese expressions
  usageNote?: string;         // Nuance, politeness/register (casual/formal/slang), or grammar note
  exampleSentence: {
    target: string;           // Example sentence in en/zh/ja
    reading?: string;         // Pinyin or Romaji/Furigana for zh/ja examples
    english: string;          // English translation (omitted/optional for en examples)
  };
}

export interface ChunkAnalysisResult {
  translations?: CueTranslation[]; // Present for zh / ja videos only; omitted for English videos
  vocabulary: VocabEntry[];
}
```

### C. On-Demand Word Lookup (`/api/lookup`)
Triggered when the user clicks any **non-highlighted** word in a subtitle:
- **Request**: `{ word, cueText, prevCueText?, nextCueText?, sourceLang, cefrLevel }`
- **Response**: Single `VocabEntry` contextualized to that exact subtitle line, automatically merged into the local session & `IndexedDB` cache so subsequent clicks are instant.

### D. Saved Vocabulary Item (for Deck, Export & Review)
```ts
export interface SavedVocabItem extends VocabEntry {
  sourceLang: SourceLanguage;
  videoTitle: string;
  sourceSubtitleLine: string;
  savedAt: number;
  reviewStats: {
    seenCount: number;
    correctCount: number;
    mastery: "new" | "learning" | "known";
    lastReviewedAt?: number;
  };
}
```

### E. API Retry & Resilience Rules
To handle rate limits, transient API outages, and occasional malformed AI outputs reliably without blocking playback:

1. **Retryable vs. Non-Retryable Classification**:
   - **Retry automatically**:
     - `429` Too Many Requests (rate limit / quota burst)
     - `500`, `502`, `503`, `504` (transient Gemini server / overload errors)
     - Network failures & request timeouts (`30s` per `/api/analyze` chunk, `15s` per `/api/lookup`)
     - Malformed / non-JSON response or schema validation failure (retried with strict JSON reminder)
   - **Fail fast (no retry)**:
     - `400` Bad Request (malformed input / unsupported parameter)
     - `401` / `403` Unauthorized / Forbidden (invalid or revoked API key)
     - `404` Not Found (invalid or unavailable Gemini model name)
     - Surface an immediate actionable error prompting the user to check their API key or model selection.
2. **Exponential Backoff with Jitter**:
   - **Max attempts**: `4` attempts total (`1` initial + `3` retries) for `/api/analyze` chunks; `3` attempts (`1` initial + `2` retries) for interactive `/api/lookup`.
   - **Delay formula**: `min(15_000, 1000 * 2^(attempt - 1)) * (0.75 + Math.random() * 0.5)` (`~1s -> ~2s -> ~4s -> ~8s`, capped at `15s`).
   - If the API returns a `Retry-After` header, wait at least that duration (capped sensibly).
3. **Output Truncation Recovery (`MAX_TOKENS`)**:
   - If a chunk hits token limits or returns truncated JSON, automatically **split the chunk in half** (down to a minimum of 10 cues) and retry each half.
4. **Chunk-Level Isolation & Concurrency Throttling**:
   - Run at most **2 chunks concurrently**; if a `429` occurs, throttle down to **1 chunk at a time** with a cooldown pause between chunks.
   - Track per-chunk state (`pending` | `analyzing` | `retrying` | `done` | `failed`) so a failing chunk never blocks already-completed chunks or video playback.
   - Expose a **"Retry Failed Chunks"** button in the progress bar (and a **"Retry Lookup"** button on failed word clicks) for manual recovery after automatic retries are exhausted.

---

## 4. UI / UX Layout & Features

### Screen 1: Setup / Landing View (or Modal)
- **API Key & Model Settings Modal**:
  - Input for Gemini API key (masked), clear note that the key stays in the browser, and link to Google AI Studio.
  - **Model Selector**: Preset dropdown defaulting to **`gemini-3.5-flash-lite`** (plus options like `gemini-3.8-flash`, `gemini-3.1-flash-lite`) and a **Custom Model ID** text input so users can use any Gemini model name.
  - **"Test Key & Model"** button that validates both the key and selected model via `/api/validate-key`.
- **Upload Card**:
  - Drag-and-drop or file picker for **Video** (`.mp4`, `.webm`, `.mkv`) and **Subtitle** (`.srt`).
  - **Video Language** selector: `English`, `Chinese (中文)`, `Japanese (日本語)` — with optional auto-detection from the `.srt` characters!
  - **Difficulty Level** selector: `A1` through `C2` with friendly labels and brief descriptions.
  - **Recent Cached Sessions** list (shows previously analyzed `.srt` files so users can jump straight back in with their video).

### Screen 2: Learning Workspace (Split View)
- **Left Pane (~66%) — Video & Interactive Subtitles**:
  - HTML5 `<video>` player with custom controls & hotkeys:
    - `Space`: Play / Pause
    - `R`: Replay current subtitle line
    - `←` / `→`: Jump to previous / next subtitle cue
    - Playback speed selector (`0.5x`, `0.75x`, `1.0x`, `1.25x`, `1.5x`)
    - Subtitle timing sync offset (`-0.5s` / `+0.5s`) for slightly out-of-sync `.srt` files
  - **Interactive Subtitle Overlay**:
    - **Primary line**: Original subtitle text with highlighted vocabulary/idioms styled distinctly (color-coded pill/underline by word vs. idiom/phrase) and non-highlighted words subtly hoverable for on-demand lookup.
    - **Dual subtitle line** (Chinese & Japanese videos only, toggleable via `D` hotkey): English translation below the original line (with an optional "Blur until hover" mode for active listening practice). Not shown or requested for English videos.
    - **Quick Toggles**: Auto-pause on click, Dual subtitles on/off (hidden for English), Subtitle font size.
  - **Analysis Progress Bar**: Subtle non-blocking indicator showing chunk progress (e.g., *"Analyzed 150 / 420 lines"*).

- **Right Pane (~34%) — Tabbed Learning Panel**:
  1. **Word Details Tab**:
     - Headword (`lemma`) + exact form in subtitle (`surfaceForm`), CEFR badge, part of speech, and reading (`IPA` / `Pinyin` / `Furigana + Romaji`).
     - **TTS Audio buttons**: Normal speed (`1x`) and Slow (`0.75x`) for both the word and the example sentence.
     - Contextual English meaning, literal meaning (for idioms), usage/tone note, and example sentence.
     - **"Save to Vocab"** button (toggles saved state).
  2. **Transcript Tab**:
     - Full scrollable subtitle list synced to current playback time with auto-scroll toggle.
     - Shows timestamps, original text with inline highlights, optional English translation, and a search/filter box ("All lines" vs. "Lines with highlighted vocab").
     - Clicking a timestamp jumps the video to that line; clicking any word opens it in **Word Details**.
  3. **Saved Vocab Tab**:
     - Lists saved words (filterable by current video or all videos, and by language).
     - Actions: Listen via TTS, jump to video timestamp (if in current video), remove, **Export CSV**, **Export Anki TSV**, and **"Start Review"** button.

### Screen 3: Flashcard & Quiz Review Mode (Modal / Full View)
Users can review either **All Highlighted Words from This Video** or **Saved Vocabulary**:
- **Flashcard Mode**:
  - Front: Target word/idiom + TTS audio button + optional hint (subtitle context sentence with blank or reading).
  - Back: Reading, English meaning, usage note, example sentence.
  - Self-rating buttons: **Needs Practice** vs. **Got It** (updates `reviewStats` in `IndexedDB`).
- **Multiple-Choice Quiz Mode**:
  - Shows a target word (with its subtitle line for context) and 4 English meanings drawn from other terms in the deck.
  - Tracks score, highlights missed words at the end, and offers a one-click **"Retry Missed Words"** loop.

---

## 5. Proposed Project Structure

```text
let's_learn/
├── plan.md
├── package.json
├── next.config.ts
├── tsconfig.json
├── src/
│   ├── app/
│   │   ├── layout.tsx
│   │   ├── page.tsx                  # Main app shell (Setup -> Workspace -> Review)
│   │   ├── globals.css
│   │   └── api/
│   │       ├── validate-key/route.ts # Quick BYOK verification endpoint
│   │       ├── analyze/route.ts      # Chunked Gemini SRT analysis (vocab + translations)
│   │       └── lookup/route.ts       # On-demand single word/phrase contextual lookup
│   ├── components/
│   │   ├── ApiKeyModal.tsx           # BYOK input, test button, instructions
│   │   ├── UploadSetup.tsx           # Video + SRT picker, lang & CEFR selectors, recent cache
│   │   ├── VideoWorkspace.tsx        # Split-screen layout & keyboard shortcut handler
│   │   ├── VideoPlayer.tsx           # HTML5 video, custom controls, timing offset
│   │   ├── SubtitleOverlay.tsx       # Highlighted + Intl.Segmenter clickable subtitles + dual sub
│   │   ├── SidePanel.tsx             # Tabbed container (Word Details, Transcript, Saved Vocab)
│   │   ├── WordDetailCard.tsx        # Contextual meaning, reading, TTS, example, save button
│   │   ├── TranscriptTab.tsx         # Synced, searchable interactive transcript
│   │   ├── SavedVocabTab.tsx         # Saved word manager + CSV/Anki export
│   │   └── ReviewModal.tsx           # Flashcard & Multiple-Choice Quiz modes
│   ├── lib/
│   │   ├── types.ts                  # Shared TypeScript interfaces
│   │   ├── srt.ts                    # SRT parser, language auto-detector, SHA-256 hashing, chunker
│   │   ├── tokenizer.ts              # Highlight matching + Intl.Segmenter fallback for en/zh/ja
│   │   ├── gemini.ts                 # @google/genai client helpers, prompts, responseSchema
│   │   ├── retry.ts                  # Retry classifier, exponential backoff + jitter, Retry-After
│   │   ├── db.ts                     # IndexedDB wrapper (analysis cache + saved vocab)
│   │   ├── tts.ts                    # Web Speech API wrapper for en-US / zh-CN / ja-JP
│   │   └── export.ts                 # CSV & Anki TSV file generator
└── └── hooks/
        ├── useAnalysisQueue.ts       # Chunked background analysis state + IndexedDB cache
        └── useSavedVocab.ts          # Reactive saved vocabulary CRUD + review stats
```

---

## 6. Implementation Phases

### Phase 1: Scaffold & Local Video/SRT Engine
- [x] Initialize Next.js (App Router, TypeScript, Tailwind CSS) and install `@google/genai`, `idb`, and `lucide-react`.
- [x] Build `src/lib/srt.ts` (robust `.srt` parser handling UTF-8/BOM, multi-line cues, HTML tag stripping, language auto-detection for `en`/`zh`/`ja`, and SHA-256 content hashing).
- [x] Build `UploadSetup` and `VideoPlayer` with local `URL.createObjectURL()` playback, speed controls, subtitle offset, and keyboard shortcuts (`Space`, `R`, `←`, `→`, `D`).

### Phase 2: BYOK Gemini Pipeline, Retry Logic & IndexedDB Caching
- [x] Build `ApiKeyModal` (`localStorage` persistence for API key + selectable Gemini model defaulting to `gemini-3.5-flash-lite`, plus `/api/validate-key` verification).
- [x] Build `src/lib/retry.ts` implementing retry classification (`429`/`5xx`/timeout/invalid JSON vs. fast-fail `400`/`401`/`403`/`404`), exponential backoff with jitter, and `Retry-After` handling.
- [x] Build `/api/analyze` using the user-selected model with strict `responseSchema` returning difficulty-filtered `vocabulary` (words, idioms, phrasal verbs, readings, examples) plus `translations` for Chinese/Japanese videos only.
- [x] Build `/api/lookup` for on-demand clicking of any non-highlighted word with surrounding cue context and retry support.
- [x] Build `src/lib/db.ts` and `useAnalysisQueue.ts` for chunked progressive analysis, adaptive chunk-splitting on truncation, `429` concurrency throttling, manual retry of failed chunks, and `IndexedDB` caching (keyed by SRT hash + language + CEFR level + model).

### Phase 3: Interactive Subtitles, TTS & Side Panel
- [x] Build `src/lib/tokenizer.ts` combining longest-match highlight spans (supporting idioms/phrasal verbs) with `Intl.Segmenter` tokenization for non-highlighted English, Chinese, and Japanese words.
- [x] Build `SubtitleOverlay` with clickable highlights, on-demand lookup loading state, auto-pause on click, and toggleable dual subtitles (including optional blur-to-reveal).
- [x] Build `src/lib/tts.ts` and `WordDetailCard` with normal/slow pronunciation audio.
- [x] Build `TranscriptTab` synced with video playback and search/filter controls.

### Phase 4: Vocabulary Deck, Export & Review Mode
- [x] Build `SavedVocabTab` backed by `IndexedDB` with CSV and Anki TSV export (`src/lib/export.ts`).
- [x] Build `ReviewModal` with **Flashcard Mode** and **Multiple-Choice Quiz Mode** + mastery tracking.
- [x] Polish empty states, API rate-limit / invalid-key error recovery, responsive layout, and verify end-to-end with unit tests and production build.
