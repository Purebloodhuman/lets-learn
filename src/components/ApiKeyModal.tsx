"use client";

import React, { useState } from "react";
import {
  CheckCircle2,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Sparkles,
  X,
  AlertCircle,
} from "lucide-react";
import {
  DEFAULT_GEMINI_MODEL,
  PRESET_GEMINI_MODELS,
} from "@/lib/types";

interface ApiKeyModalProps {
  isOpen: boolean;
  apiKey: string;
  modelName: string;
  includeBurmese: boolean;
  onSave: (apiKey: string, modelName: string, includeBurmese: boolean) => void;
  onClose: () => void;
}

export function ApiKeyModal({
  isOpen,
  apiKey,
  modelName,
  includeBurmese,
  onSave,
  onClose,
}: ApiKeyModalProps) {
  const [draftKey, setDraftKey] = useState(apiKey);
  const [draftModel, setDraftModel] = useState(modelName || DEFAULT_GEMINI_MODEL);
  const [draftBurmese, setDraftBurmese] = useState(includeBurmese);
  const [showKey, setShowKey] = useState(false);
  const [testing, setTesting] = useState(false);
  const [status, setStatus] = useState<{
    type: "idle" | "ok" | "error";
    message?: string;
  }>({ type: "idle" });

  if (!isOpen) return null;

  const isPreset = PRESET_GEMINI_MODELS.some((m) => m.id === draftModel);

  async function handleTest() {
    const cleanKey = draftKey.trim();
    const cleanModel = draftModel.trim() || DEFAULT_GEMINI_MODEL;
    if (!cleanKey) {
      setStatus({ type: "error", message: "Please paste your Gemini API key first." });
      return;
    }

    setTesting(true);
    setStatus({ type: "idle" });
    try {
      const res = await fetch("/api/validate-key", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-gemini-api-key": cleanKey,
        },
        body: JSON.stringify({ modelName: cleanModel }),
      });
      const data = (await res.json()) as { ok?: boolean; model?: string; error?: string };
      if (!res.ok) {
        setStatus({
          type: "error",
          message: data.error || `Validation failed (${res.status}).`,
        });
      } else {
        setStatus({
          type: "ok",
          message: `Connected cleanly to ${data.model || cleanModel}.`,
        });
      }
    } catch {
      setStatus({ type: "error", message: "Network error while testing connection." });
    } finally {
      setTesting(false);
    }
  }

  function handleSave() {
    onSave(draftKey.trim(), draftModel.trim() || DEFAULT_GEMINI_MODEL, draftBurmese);
    onClose();
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="api-modal-title"
    >
      <div className="w-full max-w-lg rounded-2xl border border-[var(--border)] bg-[var(--card)] shadow-2xl">
        <div className="flex items-center justify-between border-b border-[var(--border)] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--primary)]/15 text-[#FB7185]">
              <KeyRound className="h-5 w-5" />
            </div>
            <div>
              <h2 id="api-modal-title" className="text-base font-semibold text-[var(--text)]">
                Gemini API &amp; Model Settings
              </h2>
              <p className="text-xs text-[var(--muted)]">
                Bring Your Own Key — stored only in your browser
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="rounded-lg p-1.5 text-[var(--muted)] transition-colors hover:bg-[var(--elevated)] hover:text-[var(--text)] cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-5 p-5">
          {/* API Key Input */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label htmlFor="gemini-key-input" className="text-sm font-medium text-[var(--text)]">
                Gemini API Key
              </label>
              <a
                href="https://aistudio.google.com/apikey"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-xs text-[#38BDF8] hover:underline"
              >
                Get free key in AI Studio
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </div>
            <div className="relative">
              <input
                id="gemini-key-input"
                type={showKey ? "text" : "password"}
                value={draftKey}
                onChange={(e) => {
                  setDraftKey(e.target.value);
                  setStatus({ type: "idle" });
                }}
                placeholder="AIzaSy..."
                autoComplete="off"
                className="w-full rounded-xl border border-[var(--border)] bg-[var(--elevated)] px-3.5 py-2.5 pr-10 text-sm text-[var(--text)] placeholder:text-[var(--muted)]/60 focus:border-[var(--primary)] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowKey((v) => !v)}
                aria-label={showKey ? "Hide API key" : "Show API key"}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-[var(--muted)] hover:text-[var(--text)] cursor-pointer"
              >
                {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
            <p className="text-xs text-[var(--muted)]">
              Saved locally in <code className="text-[#E0F2FE]">localStorage</code> and sent only with your subtitle requests. Never logged or stored on a server.
            </p>
          </div>

          {/* Model Selector */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <label htmlFor="gemini-model-input" className="text-sm font-medium text-[var(--text)]">
                Gemini Model
              </label>
              <span className="inline-flex items-center gap-1 text-xs text-[var(--muted)]">
                <Sparkles className="h-3.5 w-3.5 text-[#FB7185]" />
                Default: {DEFAULT_GEMINI_MODEL}
              </span>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {PRESET_GEMINI_MODELS.map((preset) => {
                const selected = draftModel.trim() === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => {
                      setDraftModel(preset.id);
                      setStatus({ type: "idle" });
                    }}
                    className={`rounded-xl border p-2.5 text-left transition-colors cursor-pointer ${
                      selected
                        ? "border-[var(--primary)] bg-[var(--primary)]/15"
                        : "border-[var(--border)] bg-[var(--elevated)] hover:border-[#534377]"
                    }`}
                  >
                    <div className="text-xs font-semibold text-[var(--text)]">
                      {preset.label}
                    </div>
                    <div className="mt-0.5 text-[11px] text-[var(--muted)] leading-snug">
                      {preset.note}
                    </div>
                  </button>
                );
              })}
            </div>

            <div>
              <label
                htmlFor="gemini-model-input"
                className="mb-1 block text-xs text-[var(--muted)]"
              >
                Or enter any custom Gemini model ID {!isPreset && "(custom active)"}
              </label>
              <input
                id="gemini-model-input"
                type="text"
                value={draftModel}
                onChange={(e) => {
                  setDraftModel(e.target.value);
                  setStatus({ type: "idle" });
                }}
                placeholder={DEFAULT_GEMINI_MODEL}
                className="w-full rounded-xl border border-[var(--border)] bg-[var(--elevated)] px-3.5 py-2 font-mono text-xs text-[var(--text)] placeholder:text-[var(--muted)]/60 focus:border-[var(--primary)] focus:outline-none"
              />
            </div>
          </div>

          {/* Optional Second Explanation Language: Burmese */}
          <div className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border)] bg-[var(--elevated)]/70 px-3.5 py-3">
            <div>
              <div className="text-sm font-medium text-[var(--text)]">
                Include Burmese (<span className="myanmar-text">မြန်မာ</span>) Meaning
              </div>
              <p className="text-xs text-[var(--muted)]">
                Optional second language alongside English for meanings, examples, dual subtitles &amp; flashcards (adapts tone to video context).
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={draftBurmese}
              onClick={() => setDraftBurmese((v) => !v)}
              className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                draftBurmese ? "bg-[var(--primary)]" : "bg-[#342A4A]"
              }`}
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                  draftBurmese ? "translate-x-6" : "translate-x-1"
                }`}
              />
            </button>
          </div>

          {/* Test Result Banner */}
          {status.type !== "idle" && (
            <div
              className={`flex items-start gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
                status.type === "ok"
                  ? "border-[#4ADE80]/40 bg-[#4ADE80]/10 text-[#4ADE80]"
                  : "border-[#FB7185]/40 bg-[#FB7185]/10 text-[#FFE4E6]"
              }`}
            >
              {status.type === "ok" ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              ) : (
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#FB7185]" />
              )}
              <span>{status.message}</span>
            </div>
          )}
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-[var(--border)] px-5 py-3.5">
          <button
            type="button"
            onClick={handleTest}
            disabled={testing}
            className="inline-flex items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--elevated)] px-3.5 py-2 text-xs font-medium text-[var(--text)] transition-colors hover:border-[#534377] disabled:opacity-50 cursor-pointer"
          >
            {testing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5 text-[#38BDF8]" />}
            Test Key &amp; Model
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl px-3.5 py-2 text-xs font-medium text-[var(--muted)] hover:text-[var(--text)] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSave}
              className="rounded-xl bg-[var(--primary)] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[var(--primary-hover)] cursor-pointer"
            >
              Save Settings
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
