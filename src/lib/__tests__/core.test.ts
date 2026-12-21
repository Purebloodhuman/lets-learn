import assert from "node:assert/strict";
import test from "node:test";
import {
  chunkCues,
  detectLanguageFromCues,
  findActiveCueIndex,
  parseSrt,
} from "../srt";
import {
  ApiError,
  classifyError,
  computeBackoffMs,
  parseRetryAfterMs,
  withRetry,
} from "../retry";
import { tokenizeSubtitleLine } from "../tokenizer";
import { normalizeVocabList } from "../gemini";
import { buildCacheKey } from "../db";
import { escapeCsvCell, escapeHtml } from "../export";
import {
  extractYouTubeVideoId,
  mapYouTubeLangCode,
  parseYouTubeJson3,
} from "../youtube";
import {
  getCefrLevelsAtOrAbove,
  isAtOrAboveCefr,
  stripHtmlTags,
  type VocabEntry,
} from "../types";

test("parseSrt handles BOM, CRLF, multi-line cues, and HTML tags", () => {
  const raw = `\uFEFF1\r\n00:00:01,200 --> 00:00:04,500\r\n<i>We had to cut corners</i>\r\nto meet the deadline.\r\n\r\n2\r\n00:00:05,000 --> 00:00:08,250\r\n{\\an8}Don't give up!\r\n`;
  const cues = parseSrt(raw);
  assert.equal(cues.length, 2);
  assert.equal(cues[0].id, 1);
  assert.equal(cues[0].startMs, 1200);
  assert.equal(cues[0].endMs, 4500);
  assert.equal(cues[0].text, "We had to cut corners to meet the deadline.");
  assert.equal(cues[1].text, "Don't give up!");
});

test("detectLanguageFromCues distinguishes en, zh, and ja", () => {
  assert.equal(
    detectLanguageFromCues([
      { id: 1, startMs: 0, endMs: 1000, text: "Hello world, let us learn something new today." },
    ]),
    "en"
  );
  assert.equal(
    detectLanguageFromCues([
      { id: 1, startMs: 0, endMs: 1000, text: "今天天气真不错，我们一起去公园散步吧，顺便买点咖啡。" },
    ]),
    "zh"
  );
  assert.equal(
    detectLanguageFromCues([
      { id: 1, startMs: 0, endMs: 1000, text: "細かいミスは気にしないで、一歩ずつ着実に進もう。" },
    ]),
    "ja"
  );
});

test("chunkCues and findActiveCueIndex work accurately", () => {
  const cues = Array.from({ length: 95 }, (_, i) => ({
    id: i + 1,
    startMs: i * 2000,
    endMs: i * 2000 + 1800,
    text: `Line ${i + 1}`,
  }));
  const chunks = chunkCues(cues, 40);
  assert.equal(chunks.length, 3);
  assert.equal(chunks[0].length, 40);
  assert.equal(chunks[2].length, 15);

  assert.equal(findActiveCueIndex(cues, 2500), 1);
  assert.equal(findActiveCueIndex(cues, 1900), -1);
});

test("tokenizeSubtitleLine highlights multi-word idioms & segments CJK words", () => {
  const enVocab: VocabEntry[] = [
    {
      id: "cut_corners::1",
      cueIds: [1],
      surfaceForm: "cut corners",
      lemma: "cut corners",
      reading: "/kʌt ˈkɔːrnərz/",
      partOfSpeech: "idiom",
      category: "idiom",
      cefrLevel: "B2",
      contextualMeaning: "Take shortcuts sacrificing quality",
      exampleSentence: { target: "Don't cut corners." },
    },
    {
      id: "cut::1",
      cueIds: [1],
      surfaceForm: "cut",
      lemma: "cut",
      reading: "/kʌt/",
      partOfSpeech: "verb",
      category: "word",
      cefrLevel: "A2",
      contextualMeaning: "Slice",
      exampleSentence: { target: "Cut the paper." },
    },
  ];

  const enTokens = tokenizeSubtitleLine("We had to cut corners fast.", enVocab, "en");
  const highlighted = enTokens.filter((t) => t.vocab);
  assert.equal(highlighted.length, 1);
  assert.equal(highlighted[0].text, "cut corners");

  // Japanese segmentation + idiom highlight
  const jaVocab: VocabEntry[] = [
    {
      id: "ki_ni_suru::1",
      cueIds: [1],
      surfaceForm: "気にしないで",
      lemma: "気にする",
      reading: "きにする · ki ni suru",
      partOfSpeech: "expression",
      category: "idiom",
      cefrLevel: "B1",
      contextualMeaning: "Don't worry about it",
      exampleSentence: { target: "気にしないで。", english: "Don't worry." },
    },
  ];
  const jaTokens = tokenizeSubtitleLine("細かいミスは気にしないで進もう。", jaVocab, "ja");
  assert.equal(jaTokens.filter((t) => t.vocab).length, 1);
  assert.ok(jaTokens.filter((t) => !t.vocab && t.isWordLike).length >= 3);
});

test("retry classifier fails fast on 401/404 and retries 429/503", async () => {
  const e401 = classifyError({ status: 401, message: "API key not valid" });
  assert.equal(e401.retryable, false);
  assert.equal(e401.status, 401);

  const e404 = classifyError({ status: 404, message: "Model not found" });
  assert.equal(e404.retryable, false);

  const e429 = classifyError({ status: 429, message: "RESOURCE_EXHAUSTED" });
  assert.equal(e429.retryable, true);
  assert.equal(e429.status, 429);

  assert.equal(parseRetryAfterMs("3"), 3000);
  const delay = computeBackoffMs(2, 1000, 15000, undefined, () => 0.5);
  assert.equal(delay, 2000);

  // Verify withRetry retries transient errors and succeeds
  let attempts = 0;
  const val = await withRetry(
    async () => {
      attempts++;
      if (attempts < 3) {
        throw new ApiError("Temporary 503", { status: 503, retryable: true });
      }
      return "ok";
    },
    { maxAttempts: 4, baseDelayMs: 10, maxDelayMs: 20 }
  );
  assert.equal(val, "ok");
  assert.equal(attempts, 3);

  // Verify withRetry fails immediately on 401
  let fastFailAttempts = 0;
  await assert.rejects(
    withRetry(
      async () => {
        fastFailAttempts++;
        throw new ApiError("Bad key", { status: 401, retryable: false });
      },
      { maxAttempts: 4, baseDelayMs: 10 }
    )
  );
  assert.equal(fastFailAttempts, 1);
});

test("strict inclusive-and-above CEFR filtering keeps >= selected level only", () => {
  assert.deepEqual(getCefrLevelsAtOrAbove("B2"), ["B2", "C1", "C2"]);
  assert.equal(isAtOrAboveCefr("B1", "B2"), false);
  assert.equal(isAtOrAboveCefr("B2", "B2"), true);
  assert.equal(isAtOrAboveCefr("C1", "B2"), true);

  const raw = [
    {
      cueIds: [1],
      surfaceForm: "happy",
      lemma: "happy",
      reading: "/ˈhæpi/",
      partOfSpeech: "adjective",
      category: "word",
      cefrLevel: "A1",
      contextualMeaning: "Feeling joy",
      exampleSentence: { target: "I am happy." },
    },
    {
      cueIds: [1],
      surfaceForm: "cut corners",
      lemma: "cut corners",
      reading: "/kʌt ˈkɔːrnərz/",
      partOfSpeech: "idiom",
      category: "idiom",
      cefrLevel: "B2",
      contextualMeaning: "Take shortcuts",
      exampleSentence: { target: "Don't cut corners." },
    },
    {
      cueIds: [1],
      surfaceForm: "ubiquitous",
      lemma: "ubiquitous",
      reading: "/juːˈbɪkwɪtəs/",
      partOfSpeech: "adjective",
      category: "word",
      cefrLevel: "C1",
      contextualMeaning: "Found everywhere",
      exampleSentence: { target: "Smartphones are ubiquitous." },
    },
  ];

  const filtered = normalizeVocabList(raw, new Set([1]), "B2", {
    sourceLang: "en",
    minCefr: "B2",
  });
  assert.deepEqual(
    filtered.map((v) => v.lemma),
    ["cut corners", "ubiquitous"]
  );

  // Without minCefr (on-demand user click lookup), lower-level words are still returned
  const onDemand = normalizeVocabList([raw[0]], new Set([1]), "B2", {
    sourceLang: "en",
  });
  assert.equal(onDemand.length, 1);
  assert.equal(onDemand[0].lemma, "happy");
});

test("duplicate word filter merges same-chunk duplicates & excludes cross-chunk known lemmas", () => {
  const raw = [
    {
      cueIds: [1],
      surfaceForm: "cut corners",
      lemma: "Cut Corners",
      reading: "/kʌt ˈkɔːrnərz/",
      partOfSpeech: "idiom",
      category: "idiom",
      cefrLevel: "B2",
      contextualMeaning: "Take shortcuts sacrificing quality",
      exampleSentence: { target: "Don't cut corners." },
    },
    {
      cueIds: [4],
      surfaceForm: "cutting corners",
      lemma: "cut corners",
      reading: "/kʌt ˈkɔːrnərz/",
      partOfSpeech: "idiom",
      category: "idiom",
      cefrLevel: "B2",
      contextualMeaning: "Duplicate entry from later cue",
      exampleSentence: { target: "Stop cutting corners." },
    },
    {
      cueIds: [5],
      surfaceForm: "ambitious",
      lemma: "ambitious",
      reading: "/æmˈbɪʃəs/",
      partOfSpeech: "adjective",
      category: "word",
      cefrLevel: "B2",
      contextualMeaning: "Requiring strong effort",
      exampleSentence: { target: "An ambitious plan." },
    },
  ];

  const deduped = normalizeVocabList(raw, new Set([1, 4, 5]), "B2", {
    sourceLang: "en",
    minCefr: "B2",
    excludeLemmas: ["AMBITIOUS"],
  });

  // "ambitious" excluded because it was already analyzed in an earlier chunk;
  // two "cut corners" occurrences merged into ONE entry with both cueIds and both surfaceForms!
  assert.equal(deduped.length, 1);
  assert.deepEqual(deduped[0].cueIds, [1, 4]);
  assert.deepEqual(deduped[0].surfaceForms, ["cut corners", "cutting corners"]);

  // Tokenizer highlights the merged inflection "cutting corners" cleanly
  const tokens = tokenizeSubtitleLine("Stop cutting corners right now.", deduped, "en");
  assert.equal(tokens.filter((t) => t.vocab).length, 1);
  assert.equal(tokens.filter((t) => t.vocab)[0].text, "cutting corners");
});

test("YouTube URL extraction, language mapping, and json3 caption parsing", () => {
  assert.equal(
    extractYouTubeVideoId("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42s"),
    "dQw4w9WgXcQ"
  );
  assert.equal(extractYouTubeVideoId("https://youtu.be/dQw4w9WgXcQ"), "dQw4w9WgXcQ");
  assert.equal(
    extractYouTubeVideoId("https://youtube.com/shorts/dQw4w9WgXcQ"),
    "dQw4w9WgXcQ"
  );
  assert.equal(extractYouTubeVideoId("not-a-url"), null);

  assert.equal(mapYouTubeLangCode("en-US"), "en");
  assert.equal(mapYouTubeLangCode("zh-Hans"), "zh");
  assert.equal(mapYouTubeLangCode("ja"), "ja");
  assert.equal(mapYouTubeLangCode("fr"), null);

  const cues = parseYouTubeJson3({
    events: [
      { tStartMs: 1000, dDurationMs: 4000, segs: [{ utf8: "細かいミスは" }, { utf8: "気にしないで" }] },
      { tStartMs: 3500, dDurationMs: 2500, segs: [{ utf8: "一歩ずつ進もう" }] },
    ],
  });
  assert.equal(cues.length, 2);
  assert.equal(cues[0].text, "細かいミスは気にしないで");
  assert.ok(cues[0].endMs <= cues[1].startMs);
});

test("optional Burmese fields are preserved and separated in cache keys", () => {
  const keyEnOnly = buildCacheKey({
    srtHash: "abc123",
    sourceLang: "en",
    cefrLevel: "B2",
    modelName: "gemini-3.5-flash-lite",
    includeBurmese: false,
  });
  const keyWithMy = buildCacheKey({
    srtHash: "abc123",
    sourceLang: "en",
    cefrLevel: "B2",
    modelName: "gemini-3.5-flash-lite",
    includeBurmese: true,
  });
  assert.notEqual(keyEnOnly, keyWithMy);
  assert.ok(keyWithMy.endsWith("::my"));

  const items = normalizeVocabList(
    [
      {
        cueIds: [1],
        surfaceForm: "cut corners",
        lemma: "cut corners",
        reading: "/kʌt ˈkɔːrnərz/",
        partOfSpeech: "idiom",
        category: "idiom",
        cefrLevel: "B2",
        contextualMeaning: "Take shortcuts sacrificing quality",
        burmeseMeaning: "အရည်အသွေးလျှော့ပြီး အလွယ်လုပ်သည်",
        exampleSentence: {
          target: "Don't cut corners.",
          burmese: "အလွယ်မလုပ်ပါနဲ့။",
        },
      },
    ],
    new Set([1]),
    "B2",
    { sourceLang: "en", minCefr: "B2" }
  );

  assert.equal(items.length, 1);
  assert.equal(items[0].burmeseMeaning, "အရည်အသွေးလျှော့ပြီး အလွယ်လုပ်သည်");
  assert.equal(items[0].exampleSentence.burmese, "အလွယ်မလုပ်ပါနဲ့။");
});

test("parseSrt handles whitespace-only separators, simultaneous cues, and overlapping cues", () => {
  const raw = `1\n00:00:01,000 --> 00:00:05,000\nFirst speaker long line\n   \n2\n00:00:01,020 --> 00:00:03,000\nSimultaneous sign\n\n3\n00:00:03,000 --> 00:00:04,000\nSecond speaker overlap\n\n4\n00:00:06,000 --> 00:00:08,000\nThird line\n`;
  const cues = parseSrt(raw);
  assert.equal(cues.length, 3);
  assert.equal(cues[0].text, "First speaker long line / Simultaneous sign");
  assert.ok(cues[0].endMs < cues[1].startMs);
  assert.equal(findActiveCueIndex(cues, 2000), 0);
  assert.equal(findActiveCueIndex(cues, 3500), 1);
  assert.equal(findActiveCueIndex(cues, 7000), 2);
});

test("export escaping neutralizes HTML/XSS and spreadsheet formula injection", () => {
  assert.equal(
    escapeHtml('<script>alert("x")</script> & 1 < 2'),
    "&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; 1 &lt; 2"
  );
  assert.equal(escapeCsvCell("=SUM(A1:A2)"), "'=SUM(A1:A2)");
  assert.equal(escapeCsvCell("+cmd|'/C calc'!A0"), "'+cmd|'/C calc'!A0");
  assert.equal(escapeCsvCell('normal, "quoted"'), '"normal, ""quoted"""');
});

test("withRetry respects shouldRetry predicate to prevent nested retry storms", async () => {
  let calls = 0;
  await assert.rejects(
    withRetry(
      async () => {
        calls++;
        throw new ApiError("Rate limited", {
          status: 429,
          retryable: true,
          code: "RATE_LIMITED",
        });
      },
      {
        maxAttempts: 3,
        baseDelayMs: 5,
        shouldRetry: (err) => err.code === "INVALID_JSON",
      }
    )
  );
  assert.equal(calls, 1);
});

test("stripHtmlTags and normalizeVocabList remove stray HTML tags without harming math symbols", () => {
  assert.equal(
    stripHtmlTags("不同</i>代</i>人</i>有</i>不</i>同</i>的</i>消</i>费</i>观</i>念</i>。"),
    "不同代人有不同的消费观念。"
  );
  assert.equal(stripHtmlTags("<i>hello</i> <b>world</b><br/>x < 5"), "hello world x < 5");

  const items = normalizeVocabList(
    [
      {
        cueIds: [1],
        surfaceForm: "观念",
        lemma: "观念",
        reading: "<i>guān niàn</i>",
        partOfSpeech: "noun",
        category: "word",
        cefrLevel: "B2",
        contextualMeaning: "<b>Concept</b> or cultural mindset.",
        exampleSentence: {
          target: "不同</i>代</i>人</i>有</i>不</i>同</i>的</i>消</i>费</i>观</i>念</i>。",
          english: "<i>Different generations</i> have different consumption concepts.",
        },
      },
    ],
    new Set([1]),
    "B2",
    { sourceLang: "zh" }
  );

  assert.equal(items.length, 1);
  assert.equal(items[0].reading, "guān niàn");
  assert.equal(items[0].contextualMeaning, "Concept or cultural mindset.");
  assert.equal(items[0].exampleSentence.target, "不同代人有不同的消费观念。");
  assert.equal(
    items[0].exampleSentence.english,
    "Different generations have different consumption concepts."
  );
});
