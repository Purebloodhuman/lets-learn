import { NextRequest, NextResponse } from "next/server";
import { analyzeSubtitleChunk } from "@/lib/gemini";
import { classifyError } from "@/lib/retry";
import type { CefrLevel, SourceLanguage, SubtitleCue } from "@/lib/types";

const VALID_LANGS = new Set<SourceLanguage>(["en", "zh", "ja"]);
const VALID_CEFR = new Set<CefrLevel>(["A1", "A2", "B1", "B2", "C1", "C2"]);

export const maxDuration = 60;

export async function POST(request: NextRequest) {
  try {
    const apiKey = request.headers.get("x-gemini-api-key")?.trim();
    if (!apiKey) {
      return NextResponse.json(
        { error: "Missing Gemini API key.", code: "MISSING_API_KEY", retryable: false },
        { status: 401 }
      );
    }

    const body = (await request.json()) as {
      cues?: SubtitleCue[];
      sourceLang?: SourceLanguage;
      cefrLevel?: CefrLevel;
      modelName?: string;
      knownLemmas?: string[];
      includeBurmese?: boolean;
    };

    if (!Array.isArray(body.cues) || body.cues.length === 0) {
      return NextResponse.json(
        { error: "No subtitle cues provided.", code: "BAD_REQUEST", retryable: false },
        { status: 400 }
      );
    }

    if (!body.sourceLang || !VALID_LANGS.has(body.sourceLang)) {
      return NextResponse.json(
        { error: "Unsupported source language. Use en, zh, or ja.", code: "BAD_REQUEST", retryable: false },
        { status: 400 }
      );
    }

    if (!body.cefrLevel || !VALID_CEFR.has(body.cefrLevel)) {
      return NextResponse.json(
        { error: "Invalid CEFR level. Use A1 through C2.", code: "BAD_REQUEST", retryable: false },
        { status: 400 }
      );
    }

    const knownLemmas = Array.isArray(body.knownLemmas)
      ? body.knownLemmas
          .filter((v): v is string => typeof v === "string")
          .slice(0, 250)
      : undefined;

    const result = await analyzeSubtitleChunk({
      apiKey,
      modelName: body.modelName,
      cues: body.cues.slice(0, 80),
      sourceLang: body.sourceLang,
      cefrLevel: body.cefrLevel,
      knownLemmas,
      includeBurmese: Boolean(body.includeBurmese),
    });

    return NextResponse.json(result);
  } catch (err) {
    const classified = classifyError(err);
    return NextResponse.json(
      {
        error: classified.message,
        code: classified.code,
        retryable: classified.retryable,
        retryAfterMs: classified.retryAfterMs,
      },
      { status: classified.status || 500 }
    );
  }
}
