import type { SourceLanguage } from "./types";

const LANG_TO_BCP47: Record<SourceLanguage, string> = {
  en: "en-US",
  zh: "zh-CN",
  ja: "ja-JP",
};

export function isTtsSupported(): boolean {
  return typeof window !== "undefined" && "speechSynthesis" in window;
}

export function stopSpeaking(): void {
  if (!isTtsSupported()) return;
  window.speechSynthesis.cancel();
}

/**
 * Speak text using browser Web Speech API in the target language.
 */
export function speakText(
  text: string,
  lang: SourceLanguage,
  options?: { rate?: number; onEnd?: () => void }
): boolean {
  if (!isTtsSupported() || !text.trim()) return false;

  const synth = window.speechSynthesis;
  synth.cancel();

  const utterance = new SpeechSynthesisUtterance(text);
  const targetLang = LANG_TO_BCP47[lang];
  utterance.lang = targetLang;
  utterance.rate = options?.rate ?? 1.0;

  // Prefer a native matching voice when available
  const voices = synth.getVoices();
  const prefix = targetLang.split("-")[0].toLowerCase();
  const exactVoice =
    voices.find((v) => v.lang.toLowerCase() === targetLang.toLowerCase()) ||
    voices.find((v) => v.lang.toLowerCase().startsWith(prefix));
  if (exactVoice) {
    utterance.voice = exactVoice;
  }

  if (options?.onEnd) {
    utterance.onend = options.onEnd;
    utterance.onerror = options.onEnd;
  }

  synth.speak(utterance);
  return true;
}
