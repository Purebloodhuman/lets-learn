export class ApiError extends Error {
  status: number;
  retryable: boolean;
  retryAfterMs?: number;
  code?: string;

  constructor(
    message: string,
    options: {
      status: number;
      retryable: boolean;
      retryAfterMs?: number;
      code?: string;
    }
  ) {
    super(message);
    this.name = "ApiError";
    this.status = options.status;
    this.retryable = options.retryable;
    this.retryAfterMs = options.retryAfterMs;
    this.code = options.code;
  }
}

export interface RetryOptions {
  maxAttempts: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  timeoutMs?: number;
  shouldRetry?: (error: ApiError) => boolean;
  onRetry?: (info: {
    attempt: number;
    maxAttempts: number;
    delayMs: number;
    error: ApiError;
  }) => void;
}

/**
 * Parse a Retry-After header value (either seconds or HTTP-date) into ms.
 */
export function parseRetryAfterMs(headerVal: string | null | undefined): number | undefined {
  if (!headerVal) return undefined;
  const trimmed = headerVal.trim();
  const asSeconds = Number(trimmed);
  if (!Number.isNaN(asSeconds) && asSeconds >= 0) {
    return Math.min(asSeconds * 1000, 30_000);
  }
  const asDate = Date.parse(trimmed);
  if (!Number.isNaN(asDate)) {
    const diff = asDate - Date.now();
    if (diff > 0) return Math.min(diff, 30_000);
  }
  return undefined;
}

/**
 * Classify an unknown error (from @google/genai, fetch, or JSON parsing)
 * into a structured ApiError with explicit retryable vs fail-fast behavior.
 */
export function classifyError(err: unknown): ApiError {
  if (err instanceof ApiError) return err;

  const anyErr = err as {
    status?: number;
    statusCode?: number;
    code?: string | number;
    message?: string;
    name?: string;
    headers?: { get?: (k: string) => string | null } | Record<string, string>;
  };

  const message = anyErr?.message || String(err || "Unknown error");
  const lowerMsg = message.toLowerCase();

  // Abort / timeout
  if (
    anyErr?.name === "AbortError" ||
    lowerMsg.includes("aborted") ||
    lowerMsg.includes("timed out") ||
    lowerMsg.includes("timeout")
  ) {
    return new ApiError("Request timed out while waiting for Gemini API.", {
      status: 504,
      retryable: true,
      code: "TIMEOUT",
    });
  }

  // Extract HTTP status if present on SDK error or message text
  let status =
    typeof anyErr?.status === "number"
      ? anyErr.status
      : typeof anyErr?.statusCode === "number"
        ? anyErr.statusCode
        : typeof anyErr?.code === "number"
          ? anyErr.code
          : 0;

  if (!status) {
    const match = message.match(/\b(400|401|403|404|429|500|502|503|504)\b/);
    if (match) status = Number(match[1]);
  }

  // Extract Retry-After header if present
  let retryAfterHeader: string | null | undefined;
  if (anyErr?.headers) {
    if (typeof anyErr.headers.get === "function") {
      retryAfterHeader = anyErr.headers.get("retry-after");
    } else if (typeof anyErr.headers === "object") {
      const rec = anyErr.headers as Record<string, string>;
      retryAfterHeader = rec["retry-after"] ?? rec["Retry-After"];
    }
  }
  const retryAfterMs = parseRetryAfterMs(retryAfterHeader);

  // Non-retryable client errors (fail fast)
  if (status === 401 || status === 403 || lowerMsg.includes("api key not valid") || lowerMsg.includes("permission denied")) {
    return new ApiError("Invalid or unauthorized Gemini API key. Check your key in Settings.", {
      status: status || 401,
      retryable: false,
      code: "INVALID_API_KEY",
    });
  }

  if (status === 404 || lowerMsg.includes("is not found for api version") || lowerMsg.includes("model not found")) {
    return new ApiError("Selected Gemini model was not found or is unavailable for your key.", {
      status: 404,
      retryable: false,
      code: "MODEL_NOT_FOUND",
    });
  }

  if (status === 400) {
    return new ApiError(message || "Bad request sent to Gemini API.", {
      status: 400,
      retryable: false,
      code: "BAD_REQUEST",
    });
  }

  // Retryable rate limits & server errors
  if (status === 429 || lowerMsg.includes("resource_exhausted") || lowerMsg.includes("quota") || lowerMsg.includes("rate limit")) {
    return new ApiError("Gemini API rate limit reached (429). Retrying with backoff...", {
      status: 429,
      retryable: true,
      retryAfterMs,
      code: "RATE_LIMITED",
    });
  }

  if (status >= 500 || lowerMsg.includes("overloaded") || lowerMsg.includes("unavailable") || lowerMsg.includes("internal error")) {
    return new ApiError("Gemini API is temporarily unavailable. Retrying...", {
      status: status || 503,
      retryable: true,
      retryAfterMs,
      code: "SERVER_ERROR",
    });
  }

  // Malformed JSON / Schema mismatch
  if (err instanceof SyntaxError || lowerMsg.includes("json") || lowerMsg.includes("schema") || lowerMsg.includes("empty response")) {
    return new ApiError("Gemini returned an invalid JSON payload. Retrying...", {
      status: 502,
      retryable: true,
      code: "INVALID_JSON",
    });
  }

  // Network / fetch errors
  if (lowerMsg.includes("fetch failed") || lowerMsg.includes("network") || lowerMsg.includes("econnreset") || lowerMsg.includes("etimedout")) {
    return new ApiError("Network error while contacting Gemini API. Retrying...", {
      status: 503,
      retryable: true,
      code: "NETWORK_ERROR",
    });
  }

  return new ApiError(message, {
    status: status || 500,
    retryable: status === 0 || status >= 500,
    code: "UNKNOWN",
  });
}

/**
 * Compute exponential backoff delay with +/-25% jitter, respecting Retry-After.
 */
export function computeBackoffMs(
  attempt: number,
  baseDelayMs = 1000,
  maxDelayMs = 15_000,
  retryAfterMs?: number,
  randomFn: () => number = Math.random
): number {
  const expDelay = Math.min(maxDelayMs, baseDelayMs * Math.pow(2, Math.max(0, attempt - 1)));
  const jittered = Math.round(expDelay * (0.75 + randomFn() * 0.5));
  if (retryAfterMs && retryAfterMs > jittered) {
    return Math.min(retryAfterMs, 30_000);
  }
  return Math.min(jittered, maxDelayMs);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Execute an async operation with retry rules, exponential backoff + jitter,
 * and optional per-attempt timeout.
 */
export async function withRetry<T>(
  fn: (attempt: number, signal: AbortSignal) => Promise<T>,
  options: RetryOptions
): Promise<T> {
  const {
    maxAttempts,
    baseDelayMs = 1000,
    maxDelayMs = 15_000,
    timeoutMs,
    shouldRetry,
    onRetry,
  } = options;

  let lastError: ApiError | null = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;

    try {
      if (timeoutMs && timeoutMs > 0) {
        timer = setTimeout(() => controller.abort(), timeoutMs);
      }

      const promise = fn(attempt, controller.signal);

      if (timeoutMs && timeoutMs > 0) {
        const result = await Promise.race([
          promise,
          new Promise<never>((_, reject) => {
            controller.signal.addEventListener(
              "abort",
              () =>
                reject(
                  new ApiError("Request timed out while waiting for Gemini API.", {
                    status: 504,
                    retryable: true,
                    code: "TIMEOUT",
                  })
                ),
              { once: true }
            );
          }),
        ]);
        return result;
      }

      return await promise;
    } catch (err) {
      const classified = classifyError(err);
      lastError = classified;

      const canRetry =
        classified.retryable && (shouldRetry ? shouldRetry(classified) : true);
      if (!canRetry || attempt >= maxAttempts) {
        throw classified;
      }

      const delayMs = computeBackoffMs(
        attempt,
        baseDelayMs,
        maxDelayMs,
        classified.retryAfterMs
      );
      onRetry?.({ attempt, maxAttempts, delayMs, error: classified });
      await sleep(delayMs);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  throw lastError ?? new ApiError("Operation failed after retries.", { status: 500, retryable: false });
}
