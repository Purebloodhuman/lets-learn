import { NextRequest, NextResponse } from "next/server";
import { lookupSingleWord } from "@/lib/gemini";
import { classifyError } from "@/lib/retry";
import type { CefrLevel, SourceLanguage } from "@/lib/types";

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
      word?: string;
      cueId?: number;
      cueText?: string;
      prevCueText?: string;
      nextCueText?: string;
      sourceLang?: SourceLanguage;
      cefrLevel?: CefrLevel;
      modelName?: string;
      includeBurmese?: boolean;
      exactSelection?: boolean;
    };

    const word = body.word?.trim();
    const cueText = body.cueText?.trim();

    if (!word || !cueText || typeof body.cueId !== "number") {
      return NextResponse.json(
        { error: "Missing word, cueId, or cueText.", code: "BAD_REQUEST", retryable: false },
        { status: 400 }
      );
    }

    if (!body.sourceLang || !VALID_LANGS.has(body.sourceLang)) {
      return NextResponse.json(
        { error: "Unsupported source language.", code: "BAD_REQUEST", retryable: false },
        { status: 400 }
      );
    }

    const cefrLevel: CefrLevel =
      body.cefrLevel && VALID_CEFR.has(body.cefrLevel) ? body.cefrLevel : "B1";

    const vocab = await lookupSingleWord({
      apiKey,
      modelName: body.modelName,
      word,
      cueId: body.cueId,
      cueText,
      prevCueText: body.prevCueText,
      nextCueText: body.nextCueText,
      sourceLang: body.sourceLang,
      cefrLevel,
      includeBurmese: Boolean(body.includeBurmese),
      exactSelection: Boolean(body.exactSelection),
    });

    return NextResponse.json({ vocab });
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
