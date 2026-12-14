import { DEFAULT_GEMINI_MODEL, type AppSettings } from "./types";

const SETTINGS_KEY = "lets_learn_settings_v1";

export const DEFAULT_SETTINGS: AppSettings = {
  apiKey: "",
  modelName: DEFAULT_GEMINI_MODEL,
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
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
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
