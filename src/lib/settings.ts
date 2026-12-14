import {
  CEFR_ORDER,
  DEFAULT_GEMINI_MODEL,
  type AppSettings,
  type CefrLevel,
} from "./types";

const SETTINGS_KEY = "lets_learn_settings_v1";

export const DEFAULT_SETTINGS: AppSettings = {
  apiKey: "",
  modelName: DEFAULT_GEMINI_MODEL,
  defaultCefrLevel: "B1",
  includeBurmese: false,
  autoPauseOnClick: true,
  showDualSubtitles: true,
  blurDualSubtitles: false,
  subtitleFontSize: "md",
};

export function loadSettings(): AppSettings {
  if (typeof window === "undefined") return DEFAULT_SETTINGS;
  try {
    const raw = window.localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    const savedCefr = parsed.defaultCefrLevel;
    const validCefr: CefrLevel =
      savedCefr && CEFR_ORDER.includes(savedCefr) ? savedCefr : "B1";
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      defaultCefrLevel: validCefr,
      modelName: parsed.modelName?.trim() || DEFAULT_GEMINI_MODEL,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(next: AppSettings): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      SETTINGS_KEY,
      JSON.stringify({
        ...next,
        modelName: next.modelName.trim() || DEFAULT_GEMINI_MODEL,
      })
    );
  } catch {
    // Ignore storage quota errors
  }
}
