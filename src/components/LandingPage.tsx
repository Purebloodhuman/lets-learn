"use client";

import React, { useState } from "react";
import {
  ArrowRight,
  BookMarked,
  Check,
  ChevronDown,
  Chrome,
  Database,
  Download,
  ExternalLink,
  Film,
  Github,
  GraduationCap,
  Highlighter,
  KeyRound,
  Languages,
  Layers,
  MousePointerClick,
  Play,
  Puzzle,
  ShieldCheck,
  Sparkles,
  Volume2,
  Youtube,
} from "lucide-react";
import { isTtsSupported, speakText } from "@/lib/tts";
import type { CachedAnalysis, SourceLanguage } from "@/lib/types";

interface LandingPageProps {
  apiKeySet: boolean;
  recentAnalyses: CachedAnalysis[];
  savedVocabCount: number;
  onEnterStudio: () => void;
  onOpenSettings: () => void;
  onResumeLatest?: (cached: CachedAnalysis) => void;
}

interface DemoWord {
  id: string;
  surface: string;
  lemma: string;
  reading: string;
  pos: string;
  cefr: string;
  category: "word" | "idiom";
  meaning: string;
  burmeseMeaning: string;
  literal?: string;
  usageNote: string;
  example: {
    target: string;
    reading?: string;
    english?: string;
    burmese: string;
  };
}

interface DemoScene {
  lang: SourceLanguage;
  tabLabel: string;
  badge: string;
  videoTitle: string;
  timestamp: string;
  segments: Array<{ text: string; wordId?: string }>;
  englishSubtitle?: string;
  burmeseSubtitle: string;
  words: DemoWord[];
}

const DEMO_SCENES: Record<SourceLanguage, DemoScene> = {
  zh: {
    lang: "zh",
    tabLabel: "中文 Mandarin",
    badge: "B1+ · HSK 4",
    videoTitle: "Why Chinese People Love Hot Water? · Chinese Daily Podcast",
    timestamp: "03:45 / 20:02",
    segments: [
      { text: "医生建议我们多" },
      { text: "调理", wordId: "tiaoli" },
      { text: "身体，这确实" },
      { text: "说得有道理", wordId: "youdaoli" },
      { text: "。" },
    ],
    englishSubtitle:
      "Doctors advise us to nurse our bodies back to balance—that really makes sense.",
    burmeseSubtitle:
      "ဆရာဝန်တွေက ကျန်းမာရေးကို ပြုပြင်ထိန်းသိမ်းဖို့ အကြံပေးကြတယ်၊ ဒါက တကယ်ပဲ အကြောင်းပြချက်ရှိပါတယ်။",
    words: [
      {
        id: "tiaoli",
        surface: "调理",
        lemma: "调理",
        reading: "tiáo lǐ",
        pos: "verb",
        cefr: "B2",
        category: "word",
        meaning: "To recuperate, regulate, or nurse one's health back to balance.",
        burmeseMeaning: "ကျန်းမာရေးကို ပြုပြင်ထိန်းသိမ်းသည်၊ ကုသပေးသည်",
        literal: "adjust and manage",
        usageNote:
          "Very common in everyday Chinese wellness, diet, and traditional medicine conversations.",
        example: {
          target: "中医擅长通过饮食来调理身体。",
          reading: "zhōng yī shàn cháng tōng guò yǐn shí lái tiáo lǐ shēn tǐ.",
          english: "Traditional Chinese medicine excels at regulating the body through diet.",
          burmese:
            "တရုတ်တိုင်းရင်းဆေးပညာက အစားအသောက်ကနေတဆင့် ခန္ဓာကိုယ်ကို ပြုပြင်ထိန်းသိမ်းရာမှာ ကျွမ်းကျင်ပါတယ်။",
        },
      },
      {
        id: "youdaoli",
        surface: "说得有道理",
        lemma: "有道理",
        reading: "shuō de yǒu dào lǐ",
        pos: "expression",
        cefr: "B1",
        category: "idiom",
        meaning: "To make a good point; what someone says makes total sense.",
        burmeseMeaning: "ပြောတာ အကြောင်းပြချက်ရှိတယ်၊ မှန်ကန်တယ်",
        literal: "spoken with reason",
        usageNote:
          "Natural spoken way to agree thoughtfully with someone's explanation.",
        example: {
          target: "仔细一想，你说得有道理。",
          reading: "zǐ xì yī xiǎng, nǐ shuō de yǒu dào lǐ.",
          english: "Thinking about it carefully, you have a good point.",
          burmese: "သေချာစဉ်းစားကြည့်တော့ မင်းပြောတာ တကယ်မှန်ပါတယ်။",
        },
      },
    ],
  },
  ja: {
    lang: "ja",
    tabLabel: "日本語 Japanese",
    badge: "B2+ · JLPT N2",
    videoTitle: "Midnight Diner in Tokyo · Documentary Clip",
    timestamp: "08:12 / 16:40",
    segments: [
      { text: "どんなに忙しくても、彼は" },
      { text: "気を抜く", wordId: "kinuku" },
      { text: "ことなく" },
      { text: "丁寧", wordId: "teinei" },
      { text: "に料理を作る。" },
    ],
    englishSubtitle:
      "No matter how busy it gets, he prepares every dish carefully without ever letting his guard down.",
    burmeseSubtitle:
      "ဘယ်လောက်ပဲ အလုပ်များများ သူက အာရုံလျော့မသွားဘဲ ဟင်းပွဲတိုင်းကို ဂရုတစိုက် ချက်ပြုတ်ပါတယ်။",
    words: [
      {
        id: "kinuku",
        surface: "気を抜く",
        lemma: "気を抜く",
        reading: "きをぬく · ki o nuku",
        pos: "idiom",
        cefr: "B2",
        category: "idiom",
        meaning: "To let one's guard down; to relax one's concentration or effort.",
        burmeseMeaning: "သတိလျော့သည်၊ အာရုံလျော့သွားသည်",
        literal: "let the spirit/air out",
        usageNote:
          "Often paired with 〜ことなく or 〜ずに to emphasize unwavering focus.",
        example: {
          target: "試合が終わるまで一瞬も気を抜いてはいけない。",
          reading: "しあいがおわるまでいっしゅんもきをぬいてはいけない。",
          english: "You must not let your guard down for a second until the match ends.",
          burmese: "ပွဲမပြီးမချင်း တစ်စက္ကန့်တောင် သတိလျော့လို့မရဘူး။",
        },
      },
      {
        id: "teinei",
        surface: "丁寧",
        lemma: "丁寧",
        reading: "ていねい · teinei",
        pos: "na-adjective",
        cefr: "B2",
        category: "word",
        meaning: "Careful, thorough, and attentive to every detail (also polite).",
        burmeseMeaning: "သေသပ်ဂရုတစိုက်ရှိသော၊ ယဉ်ကျေးသော",
        usageNote:
          "Here 丁寧に describes meticulous craftsmanship rather than polite speech.",
        example: {
          target: "彼女はいつも丁寧に説明してくれる。",
          reading: "かのじょはいつもていねいにせつめいしてくれる。",
          english: "She always explains things thoroughly and clearly.",
          burmese: "သူမက အမြဲတမ်း သေသေချာချာ ရှင်းပြပေးလေ့ရှိတယ်။",
        },
      },
    ],
  },
  en: {
    lang: "en",
    tabLabel: "English",
    badge: "C1+ · Advanced",
    videoTitle: "How Attention Span Really Works · TED-Ed",
    timestamp: "02:19 / 06:04",
    segments: [
      { text: "Constant notifications can " },
      { text: "take a toll on", wordId: "taketoll" },
      { text: " your " },
      { text: "cognitive", wordId: "cognitive" },
      { text: " stamina over time." },
    ],
    burmeseSubtitle:
      "အဆက်မပြတ်တက်နေတဲ့ အသိပေးချက်တွေက အချိန်ကြာလာတာနဲ့အမျှ သင့်ဦးနှောက်ရဲ့ အာရုံစိုက်နိုင်စွမ်းကို ထိခိုက်စေနိုင်ပါတယ်။",
    words: [
      {
        id: "taketoll",
        surface: "take a toll on",
        lemma: "take a toll on",
        reading: "/teɪk ə toʊl ɒn/",
        pos: "idiom",
        cefr: "C1",
        category: "idiom",
        meaning: "To cause gradual harm, weariness, or negative impact over time.",
        burmeseMeaning: "အချိန်ကြာလာသည်နှင့်အမျှ ထိခိုက်ပျက်စီးစေသည်",
        usageNote:
          "Commonly used with health, mental energy, relationships, or performance.",
        example: {
          target: "Years of late-night shifts eventually took a toll on his sleep.",
          burmese: "နှစ်ပေါင်းများစွာ ညဘက်အလုပ်ဆင်းခဲ့တာက သူ့အိပ်စက်မှုကို ထိခိုက်စေခဲ့တယ်။",
        },
      },
      {
        id: "cognitive",
        surface: "cognitive",
        lemma: "cognitive",
        reading: "/ˈkɒɡ.nə.tɪv/",
        pos: "adjective",
        cefr: "C1",
        category: "word",
        meaning: "Related to mental processes such as thinking, memory, and attention.",
        burmeseMeaning: "ဦးနှောက်စဉ်းစားတွေးခေါ်မှုနှင့် သက်ဆိုင်သော",
        usageNote:
          "Frequent in psychology, neuroscience, and academic English.",
        example: {
          target: "Short walks between study blocks help reset cognitive fatigue.",
          burmese: "စာကျက်ချိန်ကြားထဲ ခဏလမ်းလျှောက်ပေးတာက ဦးနှောက်ပင်ပန်းမှုကို ပြန်လန်းဆန်းစေတယ်။",
        },
      },
    ],
  },
};

const FAQS = [
  {
    q: "Is Let's Learn completely free to use?",
    a: "Yes. Let's Learn is open-source (GNU GPL-3.0) with no accounts, subscriptions, or paywalls. You simply bring your own Google Gemini API key—Google AI Studio offers a generous free tier for Flash Lite models.",
  },
  {
    q: "Where are my API key, videos, and saved vocabulary stored?",
    a: "100% locally in your browser using localStorage and IndexedDB. Your Gemini API key is sent only per-request to Google Gemini and is never stored or logged on any server.",
  },
  {
    q: "How does YouTube caption grabbing work without breaking?",
    a: "Our Manifest V3 Chrome/Edge Companion Extension reads YouTube's captions directly from your active browser tab—avoiding broken server-side scrapers and IP rate limits—then opens the video in Let's Learn in one click.",
  },
  {
    q: "Which languages and Gemini models are supported?",
    a: "You can study English, Mandarin Chinese, and Japanese videos, with English explanations plus optional natural Burmese (မြန်မာ) meanings and dual subtitles. It defaults to gemini-3.5-flash-lite and lets you switch to any Gemini model ID.",
  },
];

export function LandingPage({
  apiKeySet,
  recentAnalyses,
  savedVocabCount,
  onEnterStudio,
  onOpenSettings,
  onResumeLatest,
}: LandingPageProps) {
  const [demoLang, setDemoLang] = useState<SourceLanguage>("zh");
  const [demoBurmese, setDemoBurmese] = useState(true);
  const [selectedWordId, setSelectedWordId] = useState<string>("tiaoli");
  const [openFaqIdx, setOpenFaqIdx] = useState<number | null>(0);
  const [speaking, setSpeaking] = useState(false);

  const scene = DEMO_SCENES[demoLang];
  const selectedWord =
    scene.words.find((w) => w.id === selectedWordId) ?? scene.words[0];
  const latestCached = recentAnalyses[0] ?? null;

  function handleSwitchDemoLang(next: SourceLanguage) {
    setDemoLang(next);
    setSelectedWordId(DEMO_SCENES[next].words[0].id);
  }

  function handleSpeakDemo(text: string) {
    if (!isTtsSupported()) return;
    setSpeaking(true);
    const ok = speakText(text, scene.lang, {
      rate: 0.95,
      onEnd: () => setSpeaking(false),
    });
    if (!ok) setSpeaking(false);
  }

  return (
    <div className="relative min-h-screen overflow-x-hidden bg-[var(--bg)] text-[var(--text)]">
      {/* Subtle Sakura Cinema Ambient Glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-x-0 top-0 -z-0 h-[540px] opacity-80"
        style={{
          background:
            "radial-gradient(60% 55% at 50% 0%, rgba(225, 29, 72, 0.16) 0%, rgba(56, 189, 248, 0.06) 45%, rgba(16, 13, 22, 0) 100%)",
        }}
      />

      {/* Sticky Top Navbar */}
      <header className="sticky top-0 z-40 border-b border-[var(--border)]/80 bg-[var(--bg)]/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <a href="#" className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--primary)] text-white shadow-lg shadow-[#E11D48]/30">
              <Play className="h-4 w-4 fill-current" aria-hidden="true" />
            </div>
            <div className="flex items-center gap-2">
              <span className="text-base font-bold tracking-tight text-[var(--text)]">
                Let&apos;s Learn
              </span>
              <span className="hidden rounded-md border border-[var(--border)] bg-[var(--card)] px-1.5 py-0.5 font-mono text-[10px] font-medium text-[var(--muted)] sm:inline-block">
                GPL-3.0
              </span>
            </div>
          </a>

          <nav
            aria-label="Primary navigation"
            className="hidden items-center gap-6 text-xs font-medium text-[var(--muted)] md:flex"
          >
            <a href="#demo" className="transition-colors hover:text-[var(--text)]">
              Live Demo
            </a>
            <a href="#how-it-works" className="transition-colors hover:text-[var(--text)]">
              How It Works
            </a>
            <a href="#features" className="transition-colors hover:text-[var(--text)]">
              Features
            </a>
            <a href="#extension" className="transition-colors hover:text-[var(--text)]">
              Extension
            </a>
            <a href="#faq" className="transition-colors hover:text-[var(--text)]">
              FAQ
            </a>
          </nav>

          <div className="flex items-center gap-2">
            <a
              href="https://github.com/Purebloodhuman/lets-learn"
              target="_blank"
              rel="noreferrer"
              aria-label="View source on GitHub"
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--card)] px-3 text-xs font-medium text-[var(--muted)] transition-colors hover:border-[#534377] hover:text-[var(--text)]"
            >
              <Github className="h-4 w-4" aria-hidden="true" />
              <span className="hidden sm:inline">GitHub</span>
            </a>

            <button
              type="button"
              onClick={onEnterStudio}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[var(--primary)] px-4 text-xs font-semibold text-white shadow-lg shadow-[#E11D48]/25 transition-colors hover:bg-[var(--primary-hover)] cursor-pointer"
            >
              <span>Open Studio</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      </header>

      <main className="relative z-10">
        {/* Hero Section */}
        <section className="mx-auto max-w-6xl px-4 pb-12 pt-14 text-center sm:px-6 sm:pt-20">
          <div className="mx-auto inline-flex items-center gap-2 rounded-full border border-[#FB7185]/30 bg-[#FB7185]/10 px-3.5 py-1.5 text-xs font-medium text-[#FFE4E6]">
            <Sparkles className="h-3.5 w-3.5 text-[#FB7185]" aria-hidden="true" />
            <span>Free &amp; Open Source · BYOK Gemini · Local-First Privacy</span>
          </div>

          <h1 className="mx-auto mt-6 max-w-3xl text-balance text-4xl font-extrabold tracking-tight text-[var(--text)] sm:text-5xl lg:text-6xl lg:leading-[1.08]">
            Learn languages from the{" "}
            <span className="bg-gradient-to-r from-[#FB7185] via-[#E11D48] to-[#38BDF8] bg-clip-text text-transparent">
              videos you actually love.
            </span>
          </h1>

          <p className="mx-auto mt-5 max-w-2xl text-pretty text-base leading-relaxed text-[var(--muted)] sm:text-lg">
            Turn any YouTube video or local <code className="rounded bg-[var(--elevated)] px-1.5 py-0.5 text-xs text-[var(--text)]">.mp4</code> +{" "}
            <code className="rounded bg-[var(--elevated)] px-1.5 py-0.5 text-xs text-[var(--text)]">.srt</code> into an interactive language tutor for{" "}
            <strong className="font-semibold text-[var(--text)]">English, Mandarin, and Japanese</strong>—with strict CEFR+ vocabulary highlights, drag-select translation, optional{" "}
            <strong className="font-semibold text-[#FDE68A]">Burmese (မြန်မာ)</strong> mode, and built-in flashcards.
          </p>

          {/* Primary CTAs */}
          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={onEnterStudio}
              className="inline-flex h-12 items-center gap-2 rounded-xl bg-[var(--primary)] px-6 text-sm font-semibold text-white shadow-xl shadow-[#E11D48]/30 transition-colors hover:bg-[var(--primary-hover)] cursor-pointer"
            >
              <Play className="h-4 w-4 fill-current" aria-hidden="true" />
              <span>Start Learning Now</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>

            <a
              href="#demo"
              className="inline-flex h-12 items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--card)] px-5 text-sm font-semibold text-[var(--text)] transition-colors hover:border-[#534377] hover:bg-[var(--elevated)]"
            >
              <MousePointerClick className="h-4 w-4 text-[#38BDF8]" aria-hidden="true" />
              <span>Try Interactive Demo</span>
            </a>

            {latestCached && onResumeLatest && (
              <button
                type="button"
                onClick={() => onResumeLatest(latestCached)}
                className="inline-flex h-12 items-center gap-2 rounded-xl border border-[#4ADE80]/35 bg-[#4ADE80]/10 px-4 text-xs font-semibold text-[#4ADE80] transition-colors hover:bg-[#4ADE80]/18 cursor-pointer"
              >
                <Check className="h-4 w-4" aria-hidden="true" />
                <span className="max-w-[190px] truncate">
                  Resume: {latestCached.videoTitle}
                </span>
              </button>
            )}
          </div>

          {/* Trust & Capability Strip */}
          <div className="mx-auto mt-10 flex max-w-3xl flex-wrap items-center justify-center gap-x-6 gap-y-2.5 text-xs text-[var(--muted)]">
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="h-4 w-4 text-[#4ADE80]" aria-hidden="true" />
              No accounts or paywalls
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Database className="h-4 w-4 text-[#38BDF8]" aria-hidden="true" />
              Cached locally in IndexedDB
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Youtube className="h-4 w-4 text-[#FB7185]" aria-hidden="true" />
              YouTube + Local Video
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Download className="h-4 w-4 text-[#FDE68A]" aria-hidden="true" />
              Anki TSV &amp; CSV Export
            </span>
            {savedVocabCount > 0 && (
              <span className="inline-flex items-center gap-1.5 text-[#4ADE80]">
                <BookMarked className="h-4 w-4" aria-hidden="true" />
                {savedVocabCount} saved cards ready
              </span>
            )}
          </div>
        </section>

        {/* Live Interactive Cinema Preview */}
        <section id="demo" className="mx-auto max-w-6xl scroll-mt-20 px-4 pb-20 sm:px-6">
          <div className="overflow-hidden rounded-3xl border border-[var(--border)] bg-[var(--card)] shadow-2xl shadow-black/60">
            {/* Mock Workspace Header Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] bg-[#14101D] px-4 py-3 sm:px-5">
              <div className="flex flex-wrap items-center gap-1.5">
                {(["zh", "ja", "en"] as SourceLanguage[]).map((lang) => {
                  const item = DEMO_SCENES[lang];
                  const active = demoLang === lang;
                  return (
                    <button
                      key={lang}
                      type="button"
                      onClick={() => handleSwitchDemoLang(lang)}
                      className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                        active
                          ? "bg-[var(--primary)] text-white"
                          : "border border-[var(--border)] bg-[var(--elevated)] text-[var(--muted)] hover:text-[var(--text)]"
                      }`}
                    >
                      {item.tabLabel}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setDemoBurmese((v) => !v)}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                    demoBurmese
                      ? "border-[#FBBF24]/50 bg-[#FBBF24]/15 text-[#FDE68A]"
                      : "border-[var(--border)] bg-[var(--elevated)] text-[var(--muted)] hover:text-[var(--text)]"
                  }`}
                >
                  <Languages className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>+ မြန်မာ (Burmese)</span>
                </button>
                <span className="hidden rounded-md bg-[var(--elevated)] px-2 py-1 font-mono text-[11px] text-[#38BDF8] sm:inline-block">
                  {scene.badge}
                </span>
              </div>
            </div>

            {/* Split Demo Grid */}
            <div className="grid grid-cols-1 lg:grid-cols-12">
              {/* Left: Cinema Stage + Interactive Subtitle Dock */}
              <div className="flex flex-col border-b border-[var(--border)] lg:col-span-7 lg:border-b-0 lg:border-r">
                {/* Stylized Cinema Viewport */}
                <div className="relative flex aspect-video flex-col justify-between overflow-hidden bg-gradient-to-br from-[#1B132B] via-[#120E1E] to-[#09070E] p-5 sm:p-7">
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute -right-12 -top-12 h-56 w-56 rounded-full bg-[#E11D48]/15 blur-3xl"
                  />
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute -bottom-16 -left-10 h-56 w-56 rounded-full bg-[#38BDF8]/12 blur-3xl"
                  />

                  <div className="relative z-10 flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-black/45 px-3 py-1 text-[11px] font-medium text-[var(--text)] backdrop-blur-sm">
                      <Youtube className="h-3.5 w-3.5 text-[#FB7185]" aria-hidden="true" />
                      <span className="max-w-[230px] truncate sm:max-w-[340px]">
                        {scene.videoTitle}
                      </span>
                    </span>
                    <span className="rounded-full border border-[#38BDF8]/30 bg-[#38BDF8]/10 px-2.5 py-1 text-[11px] font-medium text-[#E0F2FE]">
                      Interactive Preview
                    </span>
                  </div>

                  {/* Center Visual Hint */}
                  <div className="relative z-10 my-auto py-4 text-center">
                    <p className="text-xs font-medium uppercase tracking-widest text-[var(--muted)]">
                      Click any highlighted term below
                    </p>
                    <p className="mt-2 text-2xl font-bold tracking-tight text-white/95 sm:text-3xl">
                      {selectedWord.surface}
                    </p>
                    <p className="mt-1 font-mono text-xs text-[#38BDF8]">
                      {selectedWord.reading}
                    </p>
                  </div>

                  {/* Mini Progress Bar */}
                  <div className="relative z-10 flex items-center gap-3">
                    <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/10">
                      <div className="h-full w-2/5 rounded-full bg-[var(--primary)]" />
                    </div>
                    <span className="font-mono text-[11px] text-[var(--muted)]">
                      {scene.timestamp}
                    </span>
                  </div>
                </div>

                {/* Docked Interactive Subtitle Bar */}
                <div className="flex flex-1 flex-col items-center justify-center bg-[#0B0812] px-4 py-5 text-center">
                  <div className="rounded-xl border border-white/10 bg-[#120D1D] px-4 py-3 shadow-xl">
                    <div className="text-base font-medium leading-relaxed text-[#F8F7FC] sm:text-lg">
                      {scene.segments.map((seg, idx) => {
                        if (!seg.wordId) {
                          return <span key={idx}>{seg.text}</span>;
                        }
                        const word = scene.words.find((w) => w.id === seg.wordId);
                        if (!word) return <span key={idx}>{seg.text}</span>;
                        const isIdiom = word.category === "idiom";
                        const isSelected = word.id === selectedWord.id;
                        return (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => setSelectedWordId(word.id)}
                            className={`mx-0.5 inline rounded-md px-1.5 py-0.5 font-semibold transition-colors cursor-pointer ${
                              isIdiom
                                ? "border-b-2 border-[#FB7185] bg-[#FB7185]/25 text-[#FFE4E6] hover:bg-[#FB7185]/38"
                                : "border-b-2 border-[#38BDF8] bg-[#38BDF8]/22 text-[#E0F2FE] hover:bg-[#38BDF8]/35"
                            } ${
                              isSelected
                                ? isIdiom
                                  ? "ring-2 ring-[#FB7185]"
                                  : "ring-2 ring-[#38BDF8]"
                                : ""
                            }`}
                          >
                            {seg.text}
                          </button>
                        );
                      })}
                    </div>

                    {/* Dual Subtitles (EN hidden for English video, Burmese shown when toggled) */}
                    {(scene.englishSubtitle || demoBurmese) && (
                      <div className="mt-2 space-y-1">
                        {scene.englishSubtitle && (
                          <p className="text-xs leading-snug text-[#C9C1DC] sm:text-sm">
                            {scene.englishSubtitle}
                          </p>
                        )}
                        {demoBurmese && (
                          <p className="myanmar-text text-xs text-[#FDE68A] sm:text-sm">
                            {scene.burmeseSubtitle}
                          </p>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="mt-3 flex flex-wrap items-center justify-center gap-4 text-[11px] text-[var(--muted)]">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-2 w-2 rounded-full bg-[#38BDF8]" />
                      Vocabulary Word
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-2 w-2 rounded-full bg-[#FB7185]" />
                      Idiom / Phrase
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <Highlighter className="h-3 w-3 text-[#FDE68A]" aria-hidden="true" />
                      Drag-select any custom phrase in Studio
                    </span>
                  </div>
                </div>
              </div>

              {/* Right: Live Updating Word Detail Panel */}
              <div className="flex flex-col justify-between bg-[var(--card)] p-5 sm:p-6 lg:col-span-5">
                <div className="space-y-4">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-2xl font-bold text-[var(--text)]">
                          {selectedWord.surface}
                        </h2>
                        <span
                          className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                            selectedWord.category === "idiom"
                              ? "bg-[#FB7185]/20 text-[#FFE4E6]"
                              : "bg-[#38BDF8]/20 text-[#E0F2FE]"
                          }`}
                        >
                          {selectedWord.category === "idiom" ? "Idiom" : "Word"} ·{" "}
                          {selectedWord.cefr}
                        </span>
                      </div>
                      <p className="mt-1 font-mono text-xs text-[var(--muted)]">
                        {selectedWord.reading} · {selectedWord.pos}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleSpeakDemo(selectedWord.surface)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--elevated)] px-3 py-1.5 text-xs font-medium text-[var(--text)] transition-colors hover:border-[#38BDF8]/60 cursor-pointer"
                    >
                      <Volume2
                        className={`h-3.5 w-3.5 ${
                          speaking ? "text-[#38BDF8]" : "text-[var(--muted)]"
                        }`}
                        aria-hidden="true"
                      />
                      <span>Pronounce</span>
                    </button>
                  </div>

                  {/* Meaning Card */}
                  <div className="rounded-xl border border-[var(--border)] bg-[var(--elevated)]/70 p-3.5 space-y-2.5">
                    <div>
                      <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--muted)]">
                        Contextual Meaning
                      </p>
                      <p className="mt-1 text-sm leading-relaxed text-[var(--text)]">
                        {selectedWord.meaning}
                      </p>
                    </div>

                    {demoBurmese && (
                      <div className="border-t border-[var(--border)] pt-2.5">
                        <span className="inline-block rounded bg-[#FBBF24]/15 px-1.5 py-0.5 text-[10px] font-semibold text-[#FDE68A]">
                          မြန်မာ (Burmese)
                        </span>
                        <p className="myanmar-text mt-1 text-sm text-[#FDE68A]">
                          {selectedWord.burmeseMeaning}
                        </p>
                      </div>
                    )}

                    {selectedWord.literal && (
                      <p className="text-xs text-[var(--muted)]">
                        <span className="font-semibold text-[var(--text)]/80">
                          Literal:
                        </span>{" "}
                        {selectedWord.literal}
                      </p>
                    )}

                    <p className="text-xs leading-relaxed text-[var(--muted)]">
                      <span className="font-semibold text-[var(--text)]/80">
                        Usage note:
                      </span>{" "}
                      {selectedWord.usageNote}
                    </p>
                  </div>

                  {/* Example Sentence */}
                  <div className="rounded-xl border border-[var(--border)] bg-[#14101D] p-3.5">
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--muted)]">
                      Example Sentence
                    </p>
                    <p className="mt-1.5 text-sm font-medium text-[var(--text)]">
                      {selectedWord.example.target}
                    </p>
                    {selectedWord.example.reading && (
                      <p className="mt-0.5 font-mono text-[11px] text-[var(--muted)]">
                        {selectedWord.example.reading}
                      </p>
                    )}
                    {selectedWord.example.english && (
                      <p className="mt-1 text-xs text-[#C9C1DC]">
                        {selectedWord.example.english}
                      </p>
                    )}
                    {demoBurmese && (
                      <p className="myanmar-text mt-1 text-xs text-[#FDE68A]">
                        {selectedWord.example.burmese}
                      </p>
                    )}
                  </div>
                </div>

                <div className="mt-4 flex items-center justify-between border-t border-[var(--border)] pt-3 text-xs text-[var(--muted)]">
                  <span>Click words on the left to switch</span>
                  <button
                    type="button"
                    onClick={onEnterStudio}
                    className="inline-flex items-center gap-1 font-semibold text-[#FB7185] hover:text-white cursor-pointer"
                  >
                    <span>Try with your own video</span>
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* How It Works (3 Steps) */}
        <section
          id="how-it-works"
          className="mx-auto max-w-6xl scroll-mt-20 px-4 py-16 sm:px-6"
        >
          <div className="text-center">
            <p className="text-xs font-semibold uppercase tracking-widest text-[#FB7185]">
              How It Works
            </p>
            <h2 className="mt-2 text-balance text-2xl font-bold tracking-tight text-[var(--text)] sm:text-3xl">
              From raw video to active vocabulary in 3 steps
            </h2>
          </div>

          <div className="mt-10 grid grid-cols-1 gap-5 md:grid-cols-3">
            {[
              {
                step: "01",
                icon: Film,
                color: "text-[#FB7185]",
                bg: "bg-[#FB7185]/15 border-[#FB7185]/30",
                title: "Bring Any Video",
                body: "Click the Sakura Let's Learn button on any YouTube video via the companion extension, or drop a local .mp4 + .srt file straight into the browser.",
              },
              {
                step: "02",
                icon: Sparkles,
                color: "text-[#38BDF8]",
                bg: "bg-[#38BDF8]/15 border-[#38BDF8]/30",
                title: "Strict CEFR+ AI Analysis",
                body: "Gemini analyzes subtitles in streaming chunks—highlighting only terms at or above your chosen CEFR level (A1–C2) with zero duplicate clutter.",
              },
              {
                step: "03",
                icon: GraduationCap,
                color: "text-[#4ADE80]",
                bg: "bg-[#4ADE80]/15 border-[#4ADE80]/30",
                title: "Click, Drag-Select & Master",
                body: "Click words, drag-select any custom phrase for exact translation, save cards to your deck, drill with keyboard flashcards, or export to Anki.",
              },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.step}
                  className="relative rounded-2xl border border-[var(--border)] bg-[var(--card)] p-6"
                >
                  <div className="flex items-center justify-between">
                    <div
                      className={`flex h-10 w-10 items-center justify-center rounded-xl border ${item.bg}`}
                    >
                      <Icon className={`h-5 w-5 ${item.color}`} aria-hidden="true" />
                    </div>
                    <span className="font-mono text-xs font-bold text-[var(--muted)]/60">
                      STEP {item.step}
                    </span>
                  </div>
                  <h3 className="mt-4 text-base font-bold text-[var(--text)]">
                    {item.title}
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-[var(--muted)]">
                    {item.body}
                  </p>
                </div>
              );
            })}
          </div>
        </section>

        {/* Features Bento Grid */}
        <section
          id="features"
          className="mx-auto max-w-6xl scroll-mt-20 px-4 py-16 sm:px-6"
        >
          <div className="text-center">
            <p className="text-xs font-semibold uppercase tracking-widest text-[#38BDF8]">
              Built For Real Immersion
            </p>
            <h2 className="mt-2 text-balance text-2xl font-bold tracking-tight text-[var(--text)] sm:text-3xl">
              Every detail tuned for smoother language study
            </h2>
          </div>

          <div className="mt-10 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {[
              {
                icon: Layers,
                accent: "text-[#38BDF8]",
                title: "Strict CEFR+ Level Filtering",
                desc: "Select B2 and only see B2–C2 vocabulary & idioms—mapped to HSK and JLPT tiers, with your last level remembered automatically.",
              },
              {
                icon: Highlighter,
                accent: "text-[#FB7185]",
                title: "Click or Drag-Select Anything",
                desc: "Click highlighted terms or drag across any single character or multi-word phrase in subtitles or the transcript for an exact translation.",
              },
              {
                icon: Languages,
                accent: "text-[#FDE68A]",
                title: "Optional Burmese (မြန်မာ) Mode",
                desc: "Toggle natural Unicode Burmese meanings, example translations, and dual subtitles adapted to the video's tone and register.",
              },
              {
                icon: Youtube,
                accent: "text-[#FB7185]",
                title: "Distraction-Free Cinema Player",
                desc: "Clean YouTube & local video player with docked interactive subtitles, custom volume & speed, line replay (R), and auto-pause on lookup.",
              },
              {
                icon: GraduationCap,
                accent: "text-[#4ADE80]",
                title: "Keyboard Flashcards & Anki Export",
                desc: "Drill with Space, 1–4, Z Undo, sprint sizes (10/20/30), Word/Idiom filters, and 1-click export to Anki .tsv or spreadsheet .csv.",
              },
              {
                icon: ShieldCheck,
                accent: "text-[#38BDF8]",
                title: "100% Local-First & Private",
                desc: "Bring your own Gemini key (default gemini-3.5-flash-lite). Videos, caches, and saved decks live in your browser's IndexedDB.",
              },
            ].map((feat) => {
              const Icon = feat.icon;
              return (
                <div
                  key={feat.title}
                  className="rounded-2xl border border-[var(--border)] bg-[var(--card)] p-5 transition-colors hover:border-[#534377]"
                >
                  <Icon className={`h-5 w-5 ${feat.accent}`} aria-hidden="true" />
                  <h3 className="mt-3.5 text-base font-semibold text-[var(--text)]">
                    {feat.title}
                  </h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-[var(--muted)]">
                    {feat.desc}
                  </p>
                </div>
              );
            })}
          </div>
        </section>

        {/* Chrome / Edge Companion Extension Spotlight */}
        <section
          id="extension"
          className="mx-auto max-w-6xl scroll-mt-20 px-4 py-16 sm:px-6"
        >
          <div className="overflow-hidden rounded-3xl border border-[var(--border)] bg-gradient-to-br from-[#1A1525] via-[#1A1525] to-[#23152A] p-6 sm:p-10">
            <div className="grid grid-cols-1 items-center gap-8 lg:grid-cols-12">
              <div className="lg:col-span-7">
                <div className="inline-flex items-center gap-2 rounded-full border border-[#38BDF8]/30 bg-[#38BDF8]/10 px-3 py-1 text-xs font-medium text-[#E0F2FE]">
                  <Puzzle className="h-3.5 w-3.5 text-[#38BDF8]" aria-hidden="true" />
                  <span>Chrome &amp; Edge Companion Extension (MV3)</span>
                </div>
                <h2 className="mt-4 text-balance text-2xl font-bold tracking-tight text-[var(--text)] sm:text-3xl">
                  One click from any YouTube video straight into Let&apos;s Learn
                </h2>
                <p className="mt-3 text-sm leading-relaxed text-[var(--muted)] sm:text-base">
                  No manual <code className="rounded bg-[var(--elevated)] px-1.5 py-0.5 text-xs text-[var(--text)]">.srt</code> downloads and no flaky third-party scrapers. The companion extension reads YouTube&apos;s live captions directly from your browser session and opens your study workspace immediately.
                </p>

                <ol className="mt-5 space-y-2.5 text-sm text-[var(--text)]/90">
                  <li className="flex items-start gap-2.5">
                    <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--primary)]/20 font-mono text-[11px] font-bold text-[#FB7185]">
                      1
                    </span>
                    <span>
                      Load the <code className="rounded bg-[var(--elevated)] px-1.5 py-0.5 text-xs">extension/</code> folder unpacked in{" "}
                      <code className="rounded bg-[var(--elevated)] px-1.5 py-0.5 text-xs">chrome://extensions</code>.
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--primary)]/20 font-mono text-[11px] font-bold text-[#FB7185]">
                      2
                    </span>
                    <span>
                      Point the extension&apos;s App URL to this site (or{" "}
                      <code className="rounded bg-[var(--elevated)] px-1.5 py-0.5 text-xs">localhost:3005</code>).
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--primary)]/20 font-mono text-[11px] font-bold text-[#FB7185]">
                      3
                    </span>
                    <span>
                      Open any YouTube video and click the inline Sakura{" "}
                      <strong className="font-semibold text-[#FFE4E6]">Let&apos;s Learn</strong> button.
                    </span>
                  </li>
                </ol>

                <div className="mt-6 flex flex-wrap gap-3">
                  <a
                    href="https://github.com/Purebloodhuman/lets-learn/tree/main/extension"
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex h-10 items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--elevated)] px-4 text-xs font-semibold text-[var(--text)] transition-colors hover:border-[#FB7185]/60"
                  >
                    <Chrome className="h-4 w-4 text-[#38BDF8]" aria-hidden="true" />
                    <span>Get Extension on GitHub</span>
                    <ExternalLink className="h-3.5 w-3.5 text-[var(--muted)]" aria-hidden="true" />
                  </a>
                  <button
                    type="button"
                    onClick={onEnterStudio}
                    className="inline-flex h-10 items-center gap-2 rounded-xl bg-[var(--primary)] px-4 text-xs font-semibold text-white transition-colors hover:bg-[var(--primary-hover)] cursor-pointer"
                  >
                    <span>Or Upload Local Video + SRT</span>
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>

              {/* Right: Clean Extension Preview Card */}
              <div className="lg:col-span-5">
                <div className="rounded-2xl border border-[var(--border)] bg-[#100D16] p-5 shadow-2xl">
                  <div className="flex items-center gap-2.5 border-b border-[var(--border)] pb-3.5">
                    <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--primary)] text-white">
                      <Play className="h-4 w-4 fill-current" aria-hidden="true" />
                    </div>
                    <div>
                      <p className="text-xs font-bold text-[var(--text)]">
                        Let&apos;s Learn Companion
                      </p>
                      <p className="text-[11px] text-[var(--muted)]">
                        Grab YouTube captions from your browser
                      </p>
                    </div>
                  </div>

                  <div className="mt-4 space-y-3 text-xs">
                    <div>
                      <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--muted)]">
                        Detected Track
                      </p>
                      <div className="mt-1 rounded-lg border border-[var(--border)] bg-[var(--card)] px-3 py-2 text-[var(--text)]">
                        [ZH] Chinese (Simplified) · Captions Ready
                      </div>
                    </div>

                    <div>
                      <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--muted)]">
                        Minimum CEFR Level
                      </p>
                      <div className="mt-1 grid grid-cols-6 gap-1">
                        {["A1", "A2", "B1", "B2", "C1", "C2"].map((lvl) => (
                          <div
                            key={lvl}
                            className={`rounded-md py-1.5 text-center font-mono text-[11px] font-semibold ${
                              lvl === "B2"
                                ? "border border-[#38BDF8] bg-[#38BDF8]/20 text-[#E0F2FE]"
                                : "border border-[var(--border)] bg-[var(--card)] text-[var(--muted)]"
                            }`}
                          >
                            {lvl}
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="flex items-center justify-between rounded-lg border border-[#FBBF24]/30 bg-[#FBBF24]/10 px-3 py-2 text-[#FDE68A]">
                      <span>+ Burmese (မြန်မာ) Meaning</span>
                      <span className="flex h-4 w-4 items-center justify-center rounded bg-[#FBBF24] text-[#100D16]">
                        <Check className="h-3 w-3 stroke-[3]" aria-hidden="true" />
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={onEnterStudio}
                      className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-[var(--primary)] py-2.5 text-xs font-semibold text-white transition-colors hover:bg-[var(--primary-hover)] cursor-pointer"
                    >
                      <span>Open in Let&apos;s Learn</span>
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* FAQ Section */}
        <section id="faq" className="mx-auto max-w-3xl scroll-mt-20 px-4 py-14 sm:px-6">
          <div className="text-center">
            <p className="text-xs font-semibold uppercase tracking-widest text-[#FB7185]">
              FAQ
            </p>
            <h2 className="mt-2 text-2xl font-bold tracking-tight text-[var(--text)] sm:text-3xl">
              Quick answers before you start
            </h2>
          </div>

          <div className="mt-8 space-y-3">
            {FAQS.map((item, idx) => {
              const isOpen = openFaqIdx === idx;
              return (
                <div
                  key={item.q}
                  className="overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--card)]"
                >
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => setOpenFaqIdx(isOpen ? null : idx)}
                    className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left text-sm font-semibold text-[var(--text)] transition-colors hover:bg-[var(--elevated)]/60 cursor-pointer"
                  >
                    <span>{item.q}</span>
                    <ChevronDown
                      className={`h-4 w-4 shrink-0 text-[var(--muted)] transition-transform ${
                        isOpen ? "rotate-180 text-[#FB7185]" : ""
                      }`}
                      aria-hidden="true"
                    />
                  </button>
                  {isOpen && (
                    <div className="border-t border-[var(--border)]/70 px-5 py-4 text-sm leading-relaxed text-[var(--muted)]">
                      {item.a}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>

        {/* Final Bottom CTA Banner */}
        <section className="mx-auto max-w-6xl px-4 pb-20 pt-8 sm:px-6">
          <div className="relative overflow-hidden rounded-3xl border border-[#FB7185]/35 bg-gradient-to-r from-[#241328] via-[#1A1525] to-[#151A2E] px-6 py-12 text-center shadow-2xl sm:px-12">
            <h2 className="mx-auto max-w-xl text-balance text-2xl font-bold tracking-tight text-[var(--text)] sm:text-3xl">
              Ready to turn your watchlist into fluency?
            </h2>
            <p className="mx-auto mt-3 max-w-lg text-sm text-[var(--muted)] sm:text-base">
              Paste your free Gemini API key once, pick your CEFR level, and start learning from real dialogue in seconds.
            </p>
            <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={onEnterStudio}
                className="inline-flex h-12 items-center gap-2 rounded-xl bg-[var(--primary)] px-6 text-sm font-semibold text-white shadow-xl shadow-[#E11D48]/30 transition-colors hover:bg-[var(--primary-hover)] cursor-pointer"
              >
                <span>Open Studio</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={onOpenSettings}
                className="inline-flex h-12 items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--card)]/90 px-5 text-sm font-semibold text-[var(--text)] transition-colors hover:border-[#FB7185]/60 cursor-pointer"
              >
                <KeyRound className="h-4 w-4 text-[#FB7185]" aria-hidden="true" />
                <span>{apiKeySet ? "API Key Configured" : "Configure Gemini API Key"}</span>
              </button>
            </div>
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="border-t border-[var(--border)] bg-[#0C0912]">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 px-4 py-8 text-xs text-[var(--muted)] sm:flex-row sm:px-6">
          <div className="flex items-center gap-2">
            <span className="flex h-6 w-6 items-center justify-center rounded-md bg-[var(--primary)] text-white">
              <Play className="h-3 w-3 fill-current" aria-hidden="true" />
            </span>
            <span className="font-semibold text-[var(--text)]">Let&apos;s Learn</span>
            <span>·</span>
            <span>Interactive Video Language Learning</span>
          </div>

          <div className="flex flex-wrap items-center gap-5">
            <a
              href="https://github.com/Purebloodhuman/lets-learn"
              target="_blank"
              rel="noreferrer"
              className="transition-colors hover:text-[var(--text)]"
            >
              GitHub Repository
            </a>
            <a
              href="https://github.com/Purebloodhuman/lets-learn/blob/main/LICENSE"
              target="_blank"
              rel="noreferrer"
              className="transition-colors hover:text-[var(--text)]"
            >
              GNU GPL-3.0 License
            </a>
            <button
              type="button"
              onClick={onEnterStudio}
              className="font-medium text-[#FB7185] transition-colors hover:text-white cursor-pointer"
            >
              Launch Studio
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
