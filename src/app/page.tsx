"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { ApiKeyModal } from "@/components/ApiKeyModal";
import { ReviewModal } from "@/components/ReviewModal";
import { UploadSetup } from "@/components/UploadSetup";
import { VideoWorkspace, type MediaSource } from "@/components/VideoWorkspace";
import { useSavedVocab } from "@/hooks/useSavedVocab";
import {
  deleteCachedAnalysis,
  getCachedVideoBlob,
  listRecentAnalyses,
} from "@/lib/db";
import { DEFAULT_SETTINGS, loadSettings, saveSettings } from "@/lib/settings";
import {
  serializeCuesForHash,
  type ExtensionYouTubePayload,
} from "@/lib/youtube";
import type {
  AppSettings,
  CachedAnalysis,
  CefrLevel,
  SourceLanguage,
  SubtitleCue,
  VocabEntry,
} from "@/lib/types";

interface ActiveSession {
  mediaSource: MediaSource;
  srtText: string;
  cues: SubtitleCue[];
  sourceLang: SourceLanguage;
  cefrLevel: CefrLevel;
  initialTimeMs?: number;
}

export default function HomePage() {
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const [settingsModalOpen, setSettingsModalOpen] = useState(false);
  const [session, setSession] = useState<ActiveSession | null>(null);
  const [recentAnalyses, setRecentAnalyses] = useState<CachedAnalysis[]>([]);
  const [extensionConnected, setExtensionConnected] = useState(false);
  const [pendingYouTubeImport, setPendingYouTubeImport] =
    useState<ExtensionYouTubePayload | null>(null);

  const settingsRef = useRef<AppSettings>(DEFAULT_SETTINGS);

  const [reviewState, setReviewState] = useState<{
    open: boolean;
    sessionKey: number;
    scope: "saved" | "video";
    videoVocab: VocabEntry[];
  }>({ open: false, sessionKey: 0, scope: "saved", videoVocab: [] });
  const removeVideoVocabRef = useRef<((id: string) => void) | null>(null);

  const {
    items: savedItems,
    savedIds,
    toggleSave,
    removeSaved,
    recordReviewResult,
  } = useSavedVocab();

  const refreshRecent = useCallback(async () => {
    try {
      const list = await listRecentAnalyses(8);
      setRecentAnalyses(list);
    } catch {
      // Ignore if IndexedDB unavailable
    }
  }, []);

  useEffect(() => {
    const loaded = loadSettings();
    settingsRef.current = loaded;
    setSettings(loaded);
    setSettingsLoaded(true);
    void refreshRecent();
  }, [refreshRecent]);

  // Listen for companion browser extension messages (Option A bridge)
  useEffect(() => {
    function onMessage(event: MessageEvent) {
      if (event.source !== window || !event.data || typeof event.data !== "object") {
        return;
      }

      const data = event.data as {
        type?: string;
        payload?: ExtensionYouTubePayload;
      };

      if (data.type === "LETS_LEARN_EXT_HELLO") {
        setExtensionConnected(true);
        return;
      }

      if (data.type === "LETS_LEARN_YT_IMPORT" && data.payload) {
        setExtensionConnected(true);
        const p = data.payload;
        if (!p.videoId || !Array.isArray(p.cues) || p.cues.length === 0) return;

        // Acknowledge receipt so the extension can clear its temporary session store
        window.postMessage({ type: "LETS_LEARN_YT_IMPORT_ACK", videoId: p.videoId }, "*");

        // Sync Burmese & CEFR preferences if specified by extension popup
        const patch: Partial<AppSettings> = {};
        if (typeof p.includeBurmese === "boolean") {
          patch.includeBurmese = p.includeBurmese;
        }
        if (p.cefrLevel) {
          patch.defaultCefrLevel = p.cefrLevel;
        }
        if (Object.keys(patch).length > 0) {
          const updated = { ...settingsRef.current, ...patch };
          settingsRef.current = updated;
          saveSettings(updated);
          setSettings(updated);
        }

        const currentSettings = settingsRef.current;
        if (currentSettings.apiKey.trim()) {
          // Auto-launch straight into the YouTube learning workspace!
          setPendingYouTubeImport(null);
          setSession({
            mediaSource: {
              kind: "youtube",
              videoId: p.videoId,
              title: p.title || `YouTube (${p.videoId})`,
              trackLabel: p.trackLabel,
            },
            srtText: serializeCuesForHash(p.videoId, p.cues),
            cues: p.cues,
            sourceLang: p.sourceLang,
            cefrLevel: p.cefrLevel ?? currentSettings.defaultCefrLevel,
          });
        } else {
          // Hold imported video & prompt user to set their Gemini API key first
          setPendingYouTubeImport(p);
          setSettingsModalOpen(true);
        }
      }
    }

    window.addEventListener("message", onMessage);
    // Tell the extension bridge we're mounted and ready for any queued handoff
    window.postMessage({ type: "LETS_LEARN_APP_READY" }, "*");

    return () => window.removeEventListener("message", onMessage);
  }, []);

  const updateSettings = useCallback((patch: Partial<AppSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      settingsRef.current = next;
      saveSettings(next);
      return next;
    });
  }, []);

  async function handleDeleteCache(cacheKey: string) {
    await deleteCachedAnalysis(cacheKey);
    await refreshRecent();
  }

  async function handleOpenCachedSession(
    cached: CachedAnalysis
  ): Promise<string | null> {
    if (!cached.cues || cached.cues.length === 0) {
      return `"${cached.videoTitle}" was cached before 1-click resume was added. Load its video & .srt once more and it will open in 1 click next time (your cached AI results are still reused!).`;
    }

    // Align settings with cached session (model + Burmese toggle) so cache key matches 100%
    const nextSettings: AppSettings = {
      ...settingsRef.current,
      modelName: cached.modelName || settingsRef.current.modelName,
      includeBurmese: Boolean(cached.includeBurmese),
    };
    settingsRef.current = nextSettings;
    saveSettings(nextSettings);
    setSettings(nextSettings);

    if (cached.sourceKind === "youtube" && cached.youtubeVideoId) {
      setSession({
        mediaSource: {
          kind: "youtube",
          videoId: cached.youtubeVideoId,
          title: cached.videoTitle,
          trackLabel: cached.trackLabel,
        },
        srtText:
          cached.srtText ||
          serializeCuesForHash(cached.youtubeVideoId, cached.cues),
        cues: cached.cues,
        sourceLang: cached.sourceLang,
        cefrLevel: cached.cefrLevel,
        initialTimeMs: cached.lastTimeMs,
      });
      return null;
    }

    if (cached.sourceKind === "local") {
      const storedFile = await getCachedVideoBlob(cached.cacheKey);
      if (!storedFile) {
        return "NEEDS_LOCAL_VIDEO";
      }
      setSession({
        mediaSource: {
          kind: "local",
          videoFile: storedFile,
        },
        srtText: cached.srtText || "",
        cues: cached.cues,
        sourceLang: cached.sourceLang,
        cefrLevel: cached.cefrLevel,
        initialTimeMs: cached.lastTimeMs,
      });
      return null;
    }

    return "Could not determine video source for this cached entry.";
  }

  if (!settingsLoaded) {
    return <div className="min-h-screen bg-[var(--bg)]" />;
  }

  return (
    <>
      {session ? (
        <VideoWorkspace
          mediaSource={session.mediaSource}
          srtText={session.srtText}
          cues={session.cues}
          sourceLang={session.sourceLang}
          cefrLevel={session.cefrLevel}
          initialTimeMs={session.initialTimeMs}
          settings={settings}
          savedItems={savedItems}
          savedIds={savedIds}
          onUpdateSettings={updateSettings}
          onToggleSave={(vocab, meta) => {
            void toggleSave(vocab, meta);
          }}
          onRemoveSaved={(id) => {
            void removeSaved(id);
          }}
          onOpenSettings={() => setSettingsModalOpen(true)}
          onOpenReview={(scope, videoVocab, onRemoveVideoVocab) => {
            removeVideoVocabRef.current = onRemoveVideoVocab;
            setReviewState((prev) => ({
              open: true,
              sessionKey: prev.sessionKey + 1,
              scope,
              videoVocab,
            }));
          }}
          onBackToSetup={() => {
            setSession(null);
            setPendingYouTubeImport(null);
            void refreshRecent();
          }}
        />
      ) : (
        <UploadSetup
          apiKeySet={Boolean(settings.apiKey.trim())}
          modelName={settings.modelName}
          cefrLevel={settings.defaultCefrLevel}
          includeBurmese={settings.includeBurmese}
          extensionConnected={extensionConnected}
          pendingYouTubeImport={pendingYouTubeImport}
          recentAnalyses={recentAnalyses}
          savedVocabCount={savedItems.length}
          onChangeCefrLevel={(level) => updateSettings({ defaultCefrLevel: level })}
          onToggleBurmese={() =>
            updateSettings({ includeBurmese: !settings.includeBurmese })
          }
          onOpenSettings={() => setSettingsModalOpen(true)}
          onOpenReview={() => {
            removeVideoVocabRef.current = null;
            setReviewState((prev) => ({
              open: true,
              sessionKey: prev.sessionKey + 1,
              scope: "saved",
              videoVocab: [],
            }));
          }}
          onDeleteCache={(key) => {
            void handleDeleteCache(key);
          }}
          onOpenCachedSession={handleOpenCachedSession}
          onClearPendingImport={() => setPendingYouTubeImport(null)}
          onStartSession={(next) => {
            updateSettings({ defaultCefrLevel: next.cefrLevel });
            setPendingYouTubeImport(null);
            setSession(next);
          }}
        />
      )}

      <ApiKeyModal
        key={`${settingsModalOpen}-${settings.apiKey}-${settings.modelName}-${settings.includeBurmese}`}
        isOpen={settingsModalOpen}
        apiKey={settings.apiKey}
        modelName={settings.modelName}
        includeBurmese={settings.includeBurmese}
        onSave={(apiKey, modelName, includeBurmese) =>
          updateSettings({ apiKey, modelName, includeBurmese })
        }
        onClose={() => setSettingsModalOpen(false)}
      />

      <ReviewModal
        key={`review-${reviewState.sessionKey}`}
        isOpen={reviewState.open}
        initialScope={reviewState.scope}
        savedItems={savedItems}
        videoVocab={reviewState.videoVocab}
        videoSourceLang={session?.sourceLang}
        onRecordSavedResult={(id, knewIt) => {
          void recordReviewResult(id, knewIt);
        }}
        onDeleteCard={(id, isSavedDeck) => {
          if (isSavedDeck) {
            void removeSaved(id);
          } else {
            removeVideoVocabRef.current?.(id);
            setReviewState((prev) => ({
              ...prev,
              videoVocab: prev.videoVocab.filter((v) => v.id !== id),
            }));
          }
        }}
        onClose={() => setReviewState((s) => ({ ...s, open: false }))}
      />
    </>
  );
}
