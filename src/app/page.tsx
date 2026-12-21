"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { ApiKeyModal } from "@/components/ApiKeyModal";
import { LandingPage } from "@/components/LandingPage";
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
  sessionId: number;
  mediaSource: MediaSource;
  srtText: string;
  cues: SubtitleCue[];
  sourceLang: SourceLanguage;
  cefrLevel: CefrLevel;
  initialTimeMs?: number;
  modelName?: string;
  includeBurmese?: boolean;
}

export default function HomePage() {
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const [view, setView] = useState<"landing" | "studio">("landing");
  const [settingsModalOpen, setSettingsModalOpen] = useState(false);
  const [session, setSession] = useState<ActiveSession | null>(null);
  const [recentAnalyses, setRecentAnalyses] = useState<CachedAnalysis[]>([]);
  const [extensionConnected, setExtensionConnected] = useState(false);
  const [pendingYouTubeImport, setPendingYouTubeImport] =
    useState<ExtensionYouTubePayload | null>(null);

  const settingsRef = useRef<AppSettings>(DEFAULT_SETTINGS);
  const sessionSeqRef = useRef<number>(1);

  const [reviewState, setReviewState] = useState<{
    open: boolean;
    openToken: number;
    scope: "saved" | "video";
    videoVocab: VocabEntry[];
  }>({ open: false, openToken: 0, scope: "saved", videoVocab: [] });
  const reviewActionsRef = useRef<{
    onRemoveVideoVocab: (id: string) => void;
    onRestoreVideoVocab: (entry: VocabEntry) => void;
    onToggleSaveVideoVocab: (vocab: VocabEntry) => void;
  } | null>(null);

  const {
    items: savedItems,
    savedIds,
    toggleSave,
    removeSaved,
    restoreSaved,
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
    try {
      const params = new URLSearchParams(window.location.search);
      if (params.get("source") === "extension" || params.get("view") === "studio") {
        setView("studio");
      }
    } catch {
      // Ignore URL parse errors
    }
    setSettingsLoaded(true);
    void refreshRecent();
  }, [refreshRecent]);

  // Listen for companion browser extension messages (Option A bridge)
  useEffect(() => {
    function onMessage(event: MessageEvent) {
      if (
        event.source !== window ||
        event.origin !== window.location.origin ||
        !event.data ||
        typeof event.data !== "object"
      ) {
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
        window.postMessage(
          { type: "LETS_LEARN_YT_IMPORT_ACK", videoId: p.videoId },
          window.location.origin
        );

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
        setView("studio");
        if (currentSettings.apiKey.trim()) {
          // Auto-launch straight into the YouTube learning workspace!
          setPendingYouTubeImport(null);
          setSession({
            sessionId: sessionSeqRef.current++,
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
    window.postMessage({ type: "LETS_LEARN_APP_READY" }, window.location.origin);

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

    // Scope modelName and includeBurmese to this cached session without overwriting global settings
    const cachedModelName = cached.modelName || settingsRef.current.modelName;
    const cachedIncludeBurmese = Boolean(cached.includeBurmese);

    if (cached.sourceKind === "youtube" && cached.youtubeVideoId) {
      setSession({
        sessionId: sessionSeqRef.current++,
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
        modelName: cachedModelName,
        includeBurmese: cachedIncludeBurmese,
      });
      return null;
    }

    if (cached.sourceKind === "local") {
      const storedFile = await getCachedVideoBlob(cached.cacheKey);
      if (!storedFile) {
        return "NEEDS_LOCAL_VIDEO";
      }
      setSession({
        sessionId: sessionSeqRef.current++,
        mediaSource: {
          kind: "local",
          videoFile: storedFile,
        },
        srtText: cached.srtText || "",
        cues: cached.cues,
        sourceLang: cached.sourceLang,
        cefrLevel: cached.cefrLevel,
        initialTimeMs: cached.lastTimeMs,
        modelName: cachedModelName,
        includeBurmese: cachedIncludeBurmese,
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
          key={session.sessionId}
          mediaSource={session.mediaSource}
          srtText={session.srtText}
          cues={session.cues}
          sourceLang={session.sourceLang}
          cefrLevel={session.cefrLevel}
          initialTimeMs={session.initialTimeMs}
          sessionModelName={session.modelName}
          sessionIncludeBurmese={session.includeBurmese}
          isModalOpen={settingsModalOpen || reviewState.open}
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
          onOpenReview={(scope, videoVocab, actions) => {
            reviewActionsRef.current = actions;
            setReviewState((prev) => ({
              open: true,
              openToken: prev.openToken + 1,
              scope,
              videoVocab,
            }));
          }}
          onBackToSetup={() => {
            setSession(null);
            setPendingYouTubeImport(null);
            setView("studio");
            void refreshRecent();
          }}
        />
      ) : view === "landing" ? (
        <LandingPage
          apiKeySet={Boolean(settings.apiKey.trim())}
          recentAnalyses={recentAnalyses}
          savedVocabCount={savedItems.length}
          onEnterStudio={() => {
            setView("studio");
            window.scrollTo({ top: 0, behavior: "instant" });
          }}
          onOpenSettings={() => setSettingsModalOpen(true)}
          onResumeLatest={async (cached) => {
            const err = await handleOpenCachedSession(cached);
            if (err) {
              setView("studio");
              window.scrollTo({ top: 0, behavior: "instant" });
            }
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
          onBackToLanding={() => {
            setView("landing");
            window.scrollTo({ top: 0, behavior: "instant" });
          }}
          onChangeCefrLevel={(level) => updateSettings({ defaultCefrLevel: level })}
          onToggleBurmese={() =>
            updateSettings({ includeBurmese: !settings.includeBurmese })
          }
          onOpenSettings={() => setSettingsModalOpen(true)}
          onOpenReview={() => {
            reviewActionsRef.current = null;
            setReviewState((prev) => ({
              open: true,
              openToken: prev.openToken + 1,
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
            if (!next.preserveGlobalSettings) {
              updateSettings({ defaultCefrLevel: next.cefrLevel });
            }
            setPendingYouTubeImport(null);
            setSession({
              sessionId: sessionSeqRef.current++,
              mediaSource: next.mediaSource,
              srtText: next.srtText,
              cues: next.cues,
              sourceLang: next.sourceLang,
              cefrLevel: next.cefrLevel,
              initialTimeMs: next.initialTimeMs,
              modelName: next.modelName,
              includeBurmese: next.includeBurmese,
            });
          }}
        />
      )}

      <ApiKeyModal
        key={`${settingsModalOpen}-${settings.apiKey}-${settings.modelName}-${settings.includeBurmese}`}
        isOpen={settingsModalOpen}
        apiKey={settings.apiKey}
        modelName={settings.modelName}
        includeBurmese={settings.includeBurmese}
        onSave={(apiKey, modelName, includeBurmese) => {
          updateSettings({ apiKey, modelName, includeBurmese });
          // If user explicitly changed model/Burmese inside Settings while watching a cached video, clear the session override so the new preference takes effect
          setSession((prev) =>
            prev
              ? { ...prev, modelName: undefined, includeBurmese: undefined }
              : prev
          );
        }}
        onClose={() => setSettingsModalOpen(false)}
      />

      <ReviewModal
        key={session ? `review-session-${session.sessionId}` : "review-home"}
        isOpen={reviewState.open}
        requestedScope={reviewState.scope}
        openToken={reviewState.openToken}
        savedItems={savedItems}
        savedIds={savedIds}
        videoVocab={reviewState.videoVocab}
        videoSourceLang={session?.sourceLang}
        onRecordSavedResult={(id, knewIt) => {
          void recordReviewResult(id, knewIt);
        }}
        onToggleSaveCard={(vocab) => {
          if (reviewActionsRef.current) {
            reviewActionsRef.current.onToggleSaveVideoVocab(vocab);
          } else {
            // Saved deck fallback when opened from home screen
            const existing = savedItems.find((i) => i.id === vocab.id);
            if (existing) {
              void removeSaved(existing.id);
            }
          }
        }}
        onDeleteCard={(id, isSavedDeck) => {
          if (isSavedDeck) {
            void removeSaved(id);
          } else {
            reviewActionsRef.current?.onRemoveVideoVocab(id);
            setReviewState((prev) => ({
              ...prev,
              videoVocab: prev.videoVocab.filter((v) => v.id !== id),
            }));
          }
        }}
        onRestoreCard={(card, isSavedDeck, insertAtIndex) => {
          if (isSavedDeck && card.saved) {
            void restoreSaved(card.saved);
          } else if (!isSavedDeck && card.vocab) {
            const restored = card.vocab;
            reviewActionsRef.current?.onRestoreVideoVocab(restored);
            setReviewState((prev) => {
              if (prev.videoVocab.some((v) => v.id === restored.id)) return prev;
              const copy = [...prev.videoVocab];
              const idx =
                typeof insertAtIndex === "number"
                  ? Math.max(0, Math.min(insertAtIndex, copy.length))
                  : 0;
              copy.splice(idx, 0, restored);
              return { ...prev, videoVocab: copy };
            });
          }
        }}
        onClose={() => setReviewState((s) => ({ ...s, open: false }))}
      />
    </>
  );
}
