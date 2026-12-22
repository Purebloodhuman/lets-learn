"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ApiKeyModal } from "@/components/ApiKeyModal";
import { LandingPage } from "@/components/LandingPage";
import { useSavedVocab } from "@/hooks/useSavedVocab";
import { listRecentAnalyses } from "@/lib/db";
import { DEFAULT_SETTINGS, loadSettings, saveSettings } from "@/lib/settings";
import type { AppSettings, CachedAnalysis } from "@/lib/types";

export default function HomePage() {
  const router = useRouter();
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [settingsModalOpen, setSettingsModalOpen] = useState(false);
  const [recentAnalyses, setRecentAnalyses] = useState<CachedAnalysis[]>([]);
  const [forwardingToStudio, setForwardingToStudio] = useState(false);

  const { items: savedItems } = useSavedVocab();

  useEffect(() => {
    // Keep legacy Chrome/Edge extension handoffs (/?source=extension&v=...) working seamlessly
    try {
      const params = new URLSearchParams(window.location.search);
      if (params.get("source") === "extension" || params.get("view") === "studio") {
        setForwardingToStudio(true);
        const query = window.location.search || "";
        router.replace(`/studio${query}`);
        return;
      }
    } catch {
      // Ignore URL parse errors
    }

    setSettings(loadSettings());
    void listRecentAnalyses(4)
      .then((list) => setRecentAnalyses(list))
      .catch(() => {});
  }, [router]);

  const updateSettings = useCallback((patch: Partial<AppSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      saveSettings(next);
      return next;
    });
  }, []);

  if (forwardingToStudio) {
    return <div className="min-h-screen bg-[var(--bg)]" />;
  }

  return (
    <>
      <LandingPage
        apiKeySet={Boolean(settings.apiKey.trim())}
        recentAnalyses={recentAnalyses}
        savedVocabCount={savedItems.length}
        onEnterStudio={() => router.push("/studio")}
        onOpenSettings={() => setSettingsModalOpen(true)}
        onResumeLatest={(cached) => {
          router.push(`/studio?resume=${encodeURIComponent(cached.cacheKey)}`);
        }}
      />

      <ApiKeyModal
        key={`${settingsModalOpen}-${settings.apiKey}-${settings.modelName}-${settings.includeBurmese}`}
        isOpen={settingsModalOpen}
        apiKey={settings.apiKey}
        modelName={settings.modelName}
        includeBurmese={settings.includeBurmese}
        onSave={(apiKey, modelName, includeBurmese) => {
          updateSettings({ apiKey, modelName, includeBurmese });
        }}
        onClose={() => setSettingsModalOpen(false)}
      />
    </>
  );
}
