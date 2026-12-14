// Runs in YouTube's MAIN world so it can read live player caption tracks
// and fetch signed timedtext URLs using the user's own browser session.

(function () {
  if (window.__LETS_LEARN_YT_MAIN_INSTALLED__) return;
  window.__LETS_LEARN_YT_MAIN_INSTALLED__ = true;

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

  async function getLiveVideoInfo() {
    const expectedId = getCurrentVideoId();
    if (!expectedId) {
      return { error: "Open a YouTube video watch page first." };
    }

    // 1. Live movie_player API (always accurate across YouTube SPA navigation)
    try {
      const mp = document.getElementById("movie_player");
      if (mp && typeof mp.getPlayerResponse === "function") {
        const info = extractFromPlayerResponse(mp.getPlayerResponse(), expectedId);
        if (info) return info;
      }
    } catch {}

    // 2. ytd-watch-flexy / ytd-app data
    try {
      const app = document.querySelector("ytd-app");
      const pr = app?.data?.playerResponse;
      const info = extractFromPlayerResponse(pr, expectedId);
      if (info) return info;
    } catch {}

    // 3. Initial page global
    try {
      const info = extractFromPlayerResponse(window.ytInitialPlayerResponse, expectedId);
      if (info) return info;
    } catch {}

    // 4. Same-origin fallback fetch of current watch page HTML
    try {
      const res = await fetch(window.location.href, { credentials: "include" });
      const html = await res.text();
      const match = html.match(/ytInitialPlayerResponse\s*=\s*(\{.+?\});/s);
      if (match) {
        const parsed = JSON.parse(match[1]);
        const info = extractFromPlayerResponse(parsed, expectedId);
        if (info) return info;
      }
    } catch {}

    return { error: "Could not read YouTube player info. Try refreshing the YouTube tab." };
  }

  function decodeHtmlEntities(str) {
    const txt = document.createElement("textarea");
    txt.innerHTML = str;
    return txt.value;
  }

  function parseJson3ToCues(data) {
    if (!data || !Array.isArray(data.events)) return [];
    const out = [];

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

      const prev = out[out.length - 1];
      if (prev && prev.text === text && startMs - prev.startMs < 500) {
        prev.endMs = Math.max(prev.endMs, endMs);
        continue;
      }
      out.push({ startMs, endMs, text });
    }

    out.sort((a, b) => a.startMs - b.startMs);
    for (let i = 0; i < out.length - 1; i++) {
      if (out[i].endMs > out[i + 1].startMs) {
        out[i].endMs = Math.max(out[i].startMs + 200, out[i + 1].startMs - 10);
      }
    }
    return out.map((c, idx) => ({ id: idx + 1, ...c }));
  }

  function parseXmlToCues(xmlText) {
    const parser = new DOMParser();
    const doc = parser.parseFromString(xmlText, "text/xml");
    const nodes = Array.from(doc.querySelectorAll("text"));
    const out = [];

    for (const node of nodes) {
      const startSec = parseFloat(node.getAttribute("start") || "0");
      const durSec = parseFloat(node.getAttribute("dur") || "3");
      const text = decodeHtmlEntities(node.textContent || "")
        .replace(/\r?\n+/g, " ")
        .replace(/\s{2,}/g, " ")
        .trim();
      if (!text || Number.isNaN(startSec)) continue;

      const startMs = Math.max(0, Math.round(startSec * 1000));
      const endMs = startMs + Math.max(300, Math.round((Number.isNaN(durSec) ? 3 : durSec) * 1000));
      out.push({ startMs, endMs, text });
    }

    out.sort((a, b) => a.startMs - b.startMs);
    for (let i = 0; i < out.length - 1; i++) {
      if (out[i].endMs > out[i + 1].startMs) {
        out[i].endMs = Math.max(out[i].startMs + 200, out[i + 1].startMs - 10);
      }
    }
    return out.map((c, idx) => ({ id: idx + 1, ...c }));
  }

  async function fetchTrackCues(baseUrl) {
    // Prefer fmt=json3 first
    const sep = baseUrl.includes("?") ? "&" : "?";
    const json3Url = baseUrl.includes("fmt=")
      ? baseUrl.replace(/fmt=[^&]+/, "fmt=json3")
      : `${baseUrl}${sep}fmt=json3`;

    try {
      const res = await fetch(json3Url, { credentials: "include" });
      if (res.ok) {
        const text = await res.text();
        if (text && text.trim().startsWith("{")) {
          const cues = parseJson3ToCues(JSON.parse(text));
          if (cues.length > 0) return { cues };
        }
      }
    } catch {}

    // Fallback to default XML timedtext
    try {
      const res = await fetch(baseUrl, { credentials: "include" });
      if (res.ok) {
        const xmlText = await res.text();
        if (xmlText && xmlText.includes("<text")) {
          const cues = parseXmlToCues(xmlText);
          if (cues.length > 0) return { cues };
        }
      }
    } catch {}

    return {
      error:
        "YouTube returned empty captions for this track. Try toggling CC once on the YouTube player and clicking again.",
    };
  }

  window.addEventListener("message", async (event) => {
    if (event.source !== window || !event.data || typeof event.data !== "object") return;
    const { type, requestId, baseUrl } = event.data;

    if (type === "LETS_LEARN_YT_GET_INFO") {
      const result = await getLiveVideoInfo();
      window.postMessage({ type: "LETS_LEARN_YT_INFO_RESULT", requestId, result }, "*");
    } else if (type === "LETS_LEARN_YT_FETCH_TRACK" && baseUrl) {
      const result = await fetchTrackCues(baseUrl);
      window.postMessage({ type: "LETS_LEARN_YT_TRACK_RESULT", requestId, result }, "*");
    }
  });
})();
