// Runs in YouTube's MAIN world at document_start so it passively observes
// YouTube's own /api/timedtext requests (which carry the live PoToken `pot`),
// reads live player caption tracks, and cleanly delivers parsed SubtitleCue[].

(function () {
  if (window.__LETS_LEARN_YT_MAIN_INSTALLED__) return;
  window.__LETS_LEARN_YT_MAIN_INSTALLED__ = true;

  // Cache of captured timedtext payloads keyed by `${videoId}::${lang}` and `${videoId}::latest`
  const capturedByKey = new Map();
  const capturedPotByVideo = new Map();
  const waiters = [];

  function getCurrentVideoId() {
    const params = new URLSearchParams(window.location.search);
    const v = params.get("v");
    if (v) return v;
    const shortsMatch = window.location.pathname.match(/^\/shorts\/([A-Za-z0-9_-]{11})/);
    return shortsMatch ? shortsMatch[1] : null;
  }

  function mapLangCode(code) {
    const lower = String(code || "").toLowerCase();
    if (lower === "en" || lower.startsWith("en-")) return "en";
    if (lower === "zh" || lower.startsWith("zh-")) return "zh";
    if (lower === "ja" || lower.startsWith("ja-")) return "ja";
    return null;
  }

  function decodeHtmlEntities(str) {
    const txt = document.createElement("textarea");
    txt.innerHTML = str;
    return txt.value;
  }

  function parseJson3ToCues(data) {
    if (!data || !Array.isArray(data.events)) return [];
    const raw = [];

    for (const ev of data.events) {
      if (typeof ev.tStartMs !== "number" || !Array.isArray(ev.segs)) continue;
      const text = ev.segs
        .map((s) => (typeof s.utf8 === "string" ? s.utf8 : ""))
        .join("")
        .replace(/\r?\n+/g, " ")
        .replace(/\s{2,}/g, " ")
        .trim();
      if (!text) continue;

      const startMs = Math.max(0, Math.round(ev.tStartMs));
      const durMs =
        typeof ev.dDurationMs === "number" && ev.dDurationMs > 0
          ? Math.round(ev.dDurationMs)
          : 3000;
      const endMs = startMs + durMs;

      const prev = raw[raw.length - 1];
      if (prev && prev.text === text && startMs - prev.startMs < 500) {
        prev.endMs = Math.max(prev.endMs, endMs);
        continue;
      }
      raw.push({ startMs, endMs, text });
    }

    raw.sort((a, b) => a.startMs - b.startMs);

    // Merge tiny fragmented ASR lines into natural readable cues (up to ~85 chars / 5s)
    const merged = [];
    for (const item of raw) {
      const prev = merged[merged.length - 1];
      const gap = prev ? item.startMs - prev.endMs : 9999;
      const endsSentence = prev ? /[.!?。！？…]$/.test(prev.text) : true;
      const combinedLen = prev ? prev.text.length + item.text.length + 1 : 999;
      const combinedDur = prev ? item.endMs - prev.startMs : 9999;

      if (
        prev &&
        !endsSentence &&
        gap <= 450 &&
        prev.text.length < 48 &&
        combinedLen <= 88 &&
        combinedDur <= 5500
      ) {
        const needsSpace =
          !/[\u3040-\u30FF\u4E00-\u9FFF]$/.test(prev.text) &&
          !/^[\u3040-\u30FF\u4E00-\u9FFF]/.test(item.text);
        prev.text = `${prev.text}${needsSpace ? " " : ""}${item.text}`;
        prev.endMs = Math.max(prev.endMs, item.endMs);
      } else {
        merged.push({ ...item });
      }
    }

    for (let i = 0; i < merged.length - 1; i++) {
      if (merged[i].endMs > merged[i + 1].startMs) {
        merged[i].endMs = Math.max(merged[i].startMs + 200, merged[i + 1].startMs - 10);
      }
    }
    return merged.map((c, idx) => ({ id: idx + 1, ...c }));
  }

  function parseXmlToCues(xmlText) {
    const parser = new DOMParser();
    const doc = parser.parseFromString(xmlText, "text/xml");
    const nodes = Array.from(doc.querySelectorAll("text, p"));
    const out = [];

    for (const node of nodes) {
      let startMs;
      let durMs;
      if (node.tagName.toLowerCase() === "p") {
        startMs = parseInt(node.getAttribute("t") || "0", 10);
        durMs = parseInt(node.getAttribute("d") || "3000", 10);
      } else {
        startMs = Math.round(parseFloat(node.getAttribute("start") || "0") * 1000);
        durMs = Math.round(parseFloat(node.getAttribute("dur") || "3") * 1000);
      }
      const text = decodeHtmlEntities(node.textContent || "")
        .replace(/\r?\n+/g, " ")
        .replace(/\s{2,}/g, " ")
        .trim();
      if (!text || Number.isNaN(startMs)) continue;

      const safeStart = Math.max(0, startMs);
      const safeEnd = safeStart + Math.max(300, Number.isNaN(durMs) ? 3000 : durMs);
      out.push({ startMs: safeStart, endMs: safeEnd, text });
    }

    out.sort((a, b) => a.startMs - b.startMs);
    for (let i = 0; i < out.length - 1; i++) {
      if (out[i].endMs > out[i + 1].startMs) {
        out[i].endMs = Math.max(out[i].startMs + 200, out[i + 1].startMs - 10);
      }
    }
    return out.map((c, idx) => ({ id: idx + 1, ...c }));
  }

  function parseTimedTextPayload(rawText) {
    if (!rawText || !rawText.trim()) return [];
    const trimmed = rawText.trim();
    if (trimmed.startsWith("{")) {
      try {
        return parseJson3ToCues(JSON.parse(trimmed));
      } catch {
        return [];
      }
    }
    if (trimmed.includes("<text") || trimmed.includes("<p ")) {
      try {
        return parseXmlToCues(trimmed);
      } catch {
        return [];
      }
    }
    return [];
  }

  function recordTimedText(urlStr, bodyText) {
    try {
      const u = new URL(urlStr, window.location.origin);
      const vid = u.searchParams.get("v") || getCurrentVideoId();
      const lang = (u.searchParams.get("lang") || "").toLowerCase();
      const pot = u.searchParams.get("pot");
      if (vid && pot) {
        capturedPotByVideo.set(vid, { pot, potc: u.searchParams.get("potc") || "1", url: u.href });
      }

      const cues = parseTimedTextPayload(bodyText);
      if (!vid || cues.length === 0) return;

      const entry = { cues, lang, url: u.href, ts: Date.now() };
      if (lang) capturedByKey.set(`${vid}::${lang}`, entry);
      const mapped = mapLangCode(lang);
      if (mapped) capturedByKey.set(`${vid}::${mapped}`, entry);
      capturedByKey.set(`${vid}::latest`, entry);

      // Notify any waiting capture promises
      for (let i = waiters.length - 1; i >= 0; i--) {
        const w = waiters[i];
        if (w.videoId === vid && (!w.langPrefix || lang.startsWith(w.langPrefix))) {
          waiters.splice(i, 1);
          w.resolve(cues);
        }
      }
    } catch {}
  }

  // Passively observe fetch() for /api/timedtext responses made by YouTube's own player
  const origFetch = window.fetch;
  if (typeof origFetch === "function") {
    window.fetch = function (...args) {
      const reqUrl = typeof args[0] === "string" ? args[0] : args[0]?.url || "";
      const p = origFetch.apply(this, args);
      if (reqUrl.includes("/api/timedtext")) {
        p.then((res) => {
          if (!res || !res.ok) return;
          return res
            .clone()
            .text()
            .then((txt) => recordTimedText(res.url || reqUrl, txt));
        }).catch(() => {});
      }
      return p;
    };
  }

  // Passively observe XMLHttpRequest for /api/timedtext responses made by YouTube's own player
  const origXhrOpen = XMLHttpRequest.prototype.open;
  const origXhrSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (method, url, ...rest) {
    this.__llUrl = typeof url === "string" ? url : String(url || "");
    return origXhrOpen.call(this, method, url, ...rest);
  };
  XMLHttpRequest.prototype.send = function (...args) {
    if (this.__llUrl && this.__llUrl.includes("/api/timedtext")) {
      this.addEventListener("load", function () {
        try {
          if (this.status >= 200 && this.status < 300 && typeof this.responseText === "string") {
            recordTimedText(this.responseURL || this.__llUrl, this.responseText);
          }
        } catch {}
      });
    }
    return origXhrSend.apply(this, args);
  };

  // Also scan PerformanceResourceTiming entries for any live /api/timedtext URL + pot token
  function findPerfTimedText(videoId, langCode) {
    try {
      const entries = performance.getEntriesByType("resource") || [];
      const matching = [];
      for (let i = entries.length - 1; i >= 0; i--) {
        const name = entries[i]?.name || "";
        if (!name.includes("/api/timedtext")) continue;
        const u = new URL(name);
        if (videoId && u.searchParams.get("v") !== videoId) continue;
        matching.push(u);
      }
      if (matching.length === 0) return null;
      const lowerLang = String(langCode || "").toLowerCase();
      const exact = matching.find(
        (u) => (u.searchParams.get("lang") || "").toLowerCase() === lowerLang
      );
      const sameFamily = matching.find((u) =>
        (u.searchParams.get("lang") || "").toLowerCase().startsWith(lowerLang.split("-")[0])
      );
      const picked = exact || sameFamily || matching[0];
      return {
        url: picked.href,
        pot: picked.searchParams.get("pot"),
        potc: picked.searchParams.get("potc"),
        lang: (picked.searchParams.get("lang") || "").toLowerCase(),
      };
    } catch {
      return null;
    }
  }

  function waitForCapturedTrack(videoId, langPrefix, timeoutMs) {
    return new Promise((resolve) => {
      const entry = {
        videoId,
        langPrefix,
        resolve: (cues) => {
          clearTimeout(timer);
          resolve(cues);
        },
      };
      const timer = setTimeout(() => {
        const idx = waiters.indexOf(entry);
        if (idx >= 0) waiters.splice(idx, 1);
        resolve(null);
      }, timeoutMs);
      waiters.push(entry);
    });
  }

  function triggerPlayerCaptionLoad(languageCode, vssId) {
    try {
      const mp = document.getElementById("movie_player");
      if (mp) {
        if (typeof mp.loadModule === "function") {
          mp.loadModule("captions");
        }
        if (typeof mp.setOption === "function" && languageCode) {
          const trackOpt = vssId ? { languageCode, vss_id: vssId } : { languageCode };
          mp.setOption("captions", "track", trackOpt);
        }
      }
      // If CC button is currently off, click it once so YouTube fetches timedtext with its live pot token
      const ccBtn = document.querySelector(".ytp-subtitles-button");
      if (ccBtn && ccBtn.getAttribute("aria-pressed") !== "true") {
        ccBtn.click();
      }
    } catch {}
  }

  function extractFromPlayerResponse(pr, expectedVideoId) {
    if (!pr || typeof pr !== "object") return null;
    const vd = pr.videoDetails;
    if (!vd || !vd.videoId) return null;
    if (expectedVideoId && vd.videoId !== expectedVideoId) return null;

    const rawTracks =
      pr.captions?.playerCaptionsTracklistRenderer?.captionTracks || [];

    const tracks = rawTracks
      .filter((t) => t && t.baseUrl)
      .map((t) => {
        const label =
          t.name?.simpleText ||
          (Array.isArray(t.name?.runs) ? t.name.runs.map((r) => r.text).join("") : "") ||
          t.languageCode ||
          "Unknown";
        const isAuto = t.kind === "asr";
        return {
          baseUrl: t.baseUrl,
          languageCode: t.languageCode || "",
          vssId: t.vssId || "",
          supportedLang: mapLangCode(t.languageCode),
          name: label,
          isAuto,
        };
      });

    return {
      videoId: vd.videoId,
      title: vd.title || document.title.replace(/\s*-\s*YouTube$/, ""),
      tracks,
    };
  }

  function extractJsonObjectAfter(source, marker) {
    const markerIdx = source.indexOf(marker);
    if (markerIdx === -1) return null;
    const start = source.indexOf("{", markerIdx + marker.length);
    if (start === -1) return null;

    let depth = 0;
    let inString = false;
    let escaped = false;

    for (let i = start; i < source.length; i++) {
      const ch = source[i];
      if (inString) {
        if (escaped) {
          escaped = false;
        } else if (ch === "\\") {
          escaped = true;
        } else if (ch === '"') {
          inString = false;
        }
        continue;
      }
      if (ch === '"') {
        inString = true;
      } else if (ch === "{") {
        depth++;
      } else if (ch === "}") {
        depth--;
        if (depth === 0) {
          try {
            return JSON.parse(source.slice(start, i + 1));
          } catch {
            return null;
          }
        }
      }
    }
    return null;
  }

  async function getLiveVideoInfo() {
    const expectedId = getCurrentVideoId();
    if (!expectedId) {
      return { error: "Open a YouTube video watch page first." };
    }

    try {
      const mp = document.getElementById("movie_player");
      if (mp && typeof mp.getPlayerResponse === "function") {
        const info = extractFromPlayerResponse(mp.getPlayerResponse(), expectedId);
        if (info) return info;
      }
    } catch {}

    try {
      const app = document.querySelector("ytd-app");
      const pr = app?.data?.playerResponse;
      const info = extractFromPlayerResponse(pr, expectedId);
      if (info) return info;
    } catch {}

    try {
      const info = extractFromPlayerResponse(window.ytInitialPlayerResponse, expectedId);
      if (info) return info;
    } catch {}

    try {
      const res = await origFetch(window.location.href, { credentials: "include" });
      const html = await res.text();
      const parsed = extractJsonObjectAfter(html, "ytInitialPlayerResponse");
      if (parsed) {
        const info = extractFromPlayerResponse(parsed, expectedId);
        if (info) return info;
      }
    } catch {}

    return { error: "Could not read YouTube player info. Try refreshing the YouTube tab." };
  }

  async function tryFetchUrl(url) {
    try {
      const res = await origFetch(url, { credentials: "include" });
      if (!res.ok) return [];
      const text = await res.text();
      return parseTimedTextPayload(text);
    } catch {
      return [];
    }
  }

  function withFmtAndPot(baseUrl, fmt, potInfo) {
    const u = new URL(baseUrl, window.location.origin);
    if (fmt) u.searchParams.set("fmt", fmt);
    if (potInfo?.pot && !u.searchParams.get("pot")) {
      u.searchParams.set("pot", potInfo.pot);
      if (potInfo.potc) u.searchParams.set("potc", potInfo.potc);
    }
    return u.href;
  }

  async function fetchTrackCues(baseUrl, languageCode, vssId) {
    const videoId = getCurrentVideoId();
    const lowerLang = String(languageCode || "").toLowerCase();
    const shortLang = lowerLang.split("-")[0];

    // 1. Instant hit from our passive fetch/XHR observer (strictly matching requested language)
    if (videoId) {
      const exactHit =
        (lowerLang && capturedByKey.get(`${videoId}::${lowerLang}`)) ||
        (shortLang && capturedByKey.get(`${videoId}::${shortLang}`));
      if (exactHit && exactHit.cues.length > 0) {
        return { cues: exactHit.cues };
      }
    }

    // 2. Check PerformanceResourceTiming for a live signed /api/timedtext URL (with pot token!)
    const perfInfo = videoId ? findPerfTimedText(videoId, lowerLang) : null;
    const potInfo =
      (videoId && capturedPotByVideo.get(videoId)) ||
      (perfInfo?.pot ? { pot: perfInfo.pot, potc: perfInfo.potc || "1" } : null);

    // 2a. If perf found the exact language track URL, try it directly first
    if (perfInfo && perfInfo.lang && shortLang && perfInfo.lang.startsWith(shortLang)) {
      const cues = await tryFetchUrl(perfInfo.url);
      if (cues.length > 0) return { cues };
    }

    // 3. Try fetching baseUrl WITH the live pot token (json3, then XML)
    for (const fmt of ["json3", ""]) {
      const url = withFmtAndPot(baseUrl, fmt, potInfo);
      const cues = await tryFetchUrl(url);
      if (cues.length > 0) return { cues };
    }

    // 4. Ask YouTube's own #movie_player to load this specific caption track (generates fresh pot token)
    if (videoId) {
      const waiter = waitForCapturedTrack(videoId, shortLang, 3000);
      triggerPlayerCaptionLoad(languageCode, vssId);
      const captured = await waiter;
      if (captured && captured.length > 0) {
        return { cues: captured };
      }

      // Only accept a late capture that matches the requested language (never silently return a wrong language track!)
      const lateHit =
        (lowerLang && capturedByKey.get(`${videoId}::${lowerLang}`)) ||
        (shortLang && capturedByKey.get(`${videoId}::${shortLang}`)) ||
        (!shortLang ? capturedByKey.get(`${videoId}::latest`) : null);
      if (lateHit && lateHit.cues.length > 0) {
        return { cues: lateHit.cues };
      }

      const freshPerf = findPerfTimedText(videoId, lowerLang);
      if (freshPerf?.pot) {
        for (const fmt of ["json3", ""]) {
          const cues = await tryFetchUrl(
            withFmtAndPot(baseUrl, fmt, { pot: freshPerf.pot, potc: freshPerf.potc || "1" })
          );
          if (cues.length > 0) return { cues };
        }
      }
    }

    return {
      error:
        "Could not capture the selected caption track yet. Switch YouTube CC to that language (or refresh the YouTube tab once) and click Open in Let's Learn again.",
    };
  }

  window.addEventListener("message", async (event) => {
    if (event.source !== window || !event.data || typeof event.data !== "object") return;
    const { type, requestId, baseUrl, languageCode, vssId } = event.data;

    if (type === "LETS_LEARN_YT_GET_INFO") {
      const result = await getLiveVideoInfo();
      window.postMessage({ type: "LETS_LEARN_YT_INFO_RESULT", requestId, result }, "*");
    } else if (type === "LETS_LEARN_YT_FETCH_TRACK" && baseUrl) {
      const result = await fetchTrackCues(baseUrl, languageCode, vssId);
      window.postMessage({ type: "LETS_LEARN_YT_TRACK_RESULT", requestId, result }, "*");
    }
  });
})();
