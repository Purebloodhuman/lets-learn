import { NextRequest, NextResponse } from "next/server";
import { validateGeminiKeyAndModel } from "@/lib/gemini";
import { classifyError } from "@/lib/retry";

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

    const body = (await request.json().catch(() => ({}))) as { modelName?: string };
    const result = await validateGeminiKeyAndModel(apiKey, body.modelName);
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
