"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { ApiKeyModal } from "@/components/ApiKeyModal";
import { ReviewModal } from "@/components/ReviewModal";
import { UploadSetup } from "@/components/UploadSetup";
import { VideoWorkspace, type MediaSource } from "@/components/VideoWorkspace";
import { useSavedVocab } from "@/hooks/useSavedVocab";
import { deleteCachedAnalysis, listRecentAnalyses } from "@/lib/db";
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
}

export default function HomePage() {
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [settingsModalOpen, setSettingsModalOpen] = useState(false);
  const [session, setSession] = useState<ActiveSession | null>(null);
  const [recentAnalyses, setRecentAnalyses] = useState<CachedAnalysis[]>([]);
  const [extensionConnected, setExtensionConnected] = useState(false);
  const [pendingYouTubeImport, setPendingYouTubeImport] =
    useState<ExtensionYouTubePayload | null>(null);

  const settingsRef = useRef<AppSettings>(DEFAULT_SETTINGS);

  const [reviewState, setReviewState] = useState<{
    open: boolean;
    scope: "saved" | "video";
    videoVocab: VocabEntry[];
  }>({ open: false, scope: "saved", videoVocab: [] });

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
            cefrLevel: p.cefrLevel ?? "B1",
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

  return (
    <>
      {session ? (
        <VideoWorkspace
          mediaSource={session.mediaSource}
          srtText={session.srtText}
          cues={session.cues}
          sourceLang={session.sourceLang}
          cefrLevel={session.cefrLevel}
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
          onOpenReview={(scope, videoVocab) =>
            setReviewState({ open: true, scope, videoVocab })
          }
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
          extensionConnected={extensionConnected}
          pendingYouTubeImport={pendingYouTubeImport}
          recentAnalyses={recentAnalyses}
          savedVocabCount={savedItems.length}
          onOpenSettings={() => setSettingsModalOpen(true)}
          onOpenReview={() =>
            setReviewState({ open: true, scope: "saved", videoVocab: [] })
          }
          onDeleteCache={(key) => {
            void handleDeleteCache(key);
          }}
          onClearPendingImport={() => setPendingYouTubeImport(null)}
          onStartSession={(next) => {
            setPendingYouTubeImport(null);
            setSession(next);
          }}
        />
      )}

      <ApiKeyModal
        key={`${settingsModalOpen}-${settings.apiKey}-${settings.modelName}`}
        isOpen={settingsModalOpen}
        apiKey={settings.apiKey}
        modelName={settings.modelName}
        onSave={(apiKey, modelName) => updateSettings({ apiKey, modelName })}
        onClose={() => setSettingsModalOpen(false)}
      />

      <ReviewModal
        key={`review-${reviewState.open}-${reviewState.scope}-${reviewState.videoVocab.length}`}
        isOpen={reviewState.open}
        initialScope={reviewState.scope}
        savedItems={savedItems}
        videoVocab={reviewState.videoVocab}
        videoSourceLang={session?.sourceLang}
        onRecordSavedResult={(id, knewIt) => {
          void recordReviewResult(id, knewIt);
        }}
        onClose={() => setReviewState((s) => ({ ...s, open: false }))}
      />
    </>
  );
}
