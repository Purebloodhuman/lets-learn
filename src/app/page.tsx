"use client";

import React, { useCallback, useEffect, useState } from "react";
import { ApiKeyModal } from "@/components/ApiKeyModal";
import { ReviewModal } from "@/components/ReviewModal";
import { UploadSetup } from "@/components/UploadSetup";
import { VideoWorkspace } from "@/components/VideoWorkspace";
import { useSavedVocab } from "@/hooks/useSavedVocab";
import { deleteCachedAnalysis, listRecentAnalyses } from "@/lib/db";
import { DEFAULT_SETTINGS, loadSettings, saveSettings } from "@/lib/settings";
import type {
  AppSettings,
  CachedAnalysis,
  CefrLevel,
  SourceLanguage,
  SubtitleCue,
  VocabEntry,
} from "@/lib/types";

interface ActiveSession {
  videoFile: File;
  srtFile: File;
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
    setSettings(loadSettings());
    void refreshRecent();
  }, [refreshRecent]);

  const updateSettings = useCallback((patch: Partial<AppSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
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
          videoFile={session.videoFile}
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
            void refreshRecent();
          }}
        />
      ) : (
        <UploadSetup
          apiKeySet={Boolean(settings.apiKey.trim())}
          modelName={settings.modelName}
          recentAnalyses={recentAnalyses}
          savedVocabCount={savedItems.length}
          onOpenSettings={() => setSettingsModalOpen(true)}
          onOpenReview={() =>
            setReviewState({ open: true, scope: "saved", videoVocab: [] })
          }
          onDeleteCache={(key) => {
            void handleDeleteCache(key);
          }}
          onStartSession={(next) => setSession(next)}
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
