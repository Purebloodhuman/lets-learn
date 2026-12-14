// Isolated-world content script on youtube.com.
// Bridges extension popup <-> youtube-main.js and injects a quick "Let's Learn" button.

(function () {
  const pending = new Map();
  let reqSeq = 1;

  function askMainWorld(requestType, responseType, extra = {}) {
    return new Promise((resolve) => {
      const requestId = `ll_${Date.now()}_${reqSeq++}`;
      const timer = setTimeout(() => {
        pending.delete(requestId);
        resolve({ error: "Timed out waiting for YouTube page data." });
      }, 10_000);

      pending.set(requestId, { responseType, resolve, timer });
      window.postMessage({ type: requestType, requestId, ...extra }, "*");
    });
  }

  window.addEventListener("message", (event) => {
    if (event.source !== window || !event.data || typeof event.data !== "object") return;
    const { type, requestId, result } = event.data;
    const entry = pending.get(requestId);
    if (!entry || entry.responseType !== type) return;
    clearTimeout(entry.timer);
    pending.delete(requestId);
    entry.resolve(result);
  });

  // Handle messages from popup.js
  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg?.type === "GET_YT_INFO") {
      askMainWorld("LETS_LEARN_YT_GET_INFO", "LETS_LEARN_YT_INFO_RESULT").then(sendResponse);
      return true;
    }
    if (msg?.type === "FETCH_YT_CAPTIONS" && msg.baseUrl) {
      askMainWorld("LETS_LEARN_YT_FETCH_TRACK", "LETS_LEARN_YT_TRACK_RESULT", {
        baseUrl: msg.baseUrl,
        languageCode: msg.languageCode,
        vssId: msg.vssId,
      }).then(sendResponse);
      return true;
    }
  });

  // Inject a subtle Sakura Cinema "Let's Learn" button on YouTube watch pages
  const BTN_ID = "lets-learn-yt-inject-btn";

  function pickBestTrack(tracks) {
    const supported = tracks.filter((t) => t.supportedLang);
    if (supported.length === 0) return null;
    // Prefer manual over auto-generated
    return supported.find((t) => !t.isAuto) || supported[0];
  }

  async function handleQuickLaunch(btn) {
    const origText = btn.textContent;
    btn.disabled = true;
    btn.textContent = "Grabbing captions...";

    try {
      const info = await askMainWorld("LETS_LEARN_YT_GET_INFO", "LETS_LEARN_YT_INFO_RESULT");
      if (!info || info.error) {
        alert(info?.error || "Could not read video info.");
        return;
      }

      const best = pickBestTrack(info.tracks || []);
      if (!best) {
        alert(
          "No English, Chinese, or Japanese captions found on this video. Open the extension popup to inspect available tracks."
        );
        return;
      }

      const fetched = await askMainWorld(
        "LETS_LEARN_YT_FETCH_TRACK",
        "LETS_LEARN_YT_TRACK_RESULT",
        { baseUrl: best.baseUrl, languageCode: best.languageCode, vssId: best.vssId }
      );
      if (!fetched || fetched.error || !fetched.cues?.length) {
        alert(fetched?.error || "Failed to fetch captions.");
        return;
      }

      const stored = await chrome.storage.local.get(["cefrLevel", "appUrl", "includeBurmese"]);
      chrome.runtime.sendMessage({
        type: "HANDOFF_TO_APP",
        appUrl: stored.appUrl || "http://localhost:3005",
        payload: {
          videoId: info.videoId,
          title: info.title,
          sourceLang: best.supportedLang,
          trackLabel: `${best.name}${best.isAuto ? " (Auto)" : ""}`,
          cues: fetched.cues,
          cefrLevel: stored.cefrLevel || "B1",
          includeBurmese: Boolean(stored.includeBurmese),
        },
      });
    } finally {
      btn.disabled = false;
      btn.textContent = origText;
    }
  }

  function ensureButton() {
    if (!window.location.pathname.startsWith("/watch")) return;
    if (document.getElementById(BTN_ID)) return;

    const actionsBar =
      document.querySelector("ytd-watch-metadata #top-level-buttons-computed") ||
      document.querySelector("#actions-inner #top-level-buttons-computed");
    if (!actionsBar) return;

    const btn = document.createElement("button");
    btn.id = BTN_ID;
    btn.type = "button";
    btn.textContent = "Let's Learn";
    btn.title = "Grab captions & open in Let's Learn";
    Object.assign(btn.style, {
      marginLeft: "8px",
      padding: "0 14px",
      height: "36px",
      borderRadius: "18px",
      border: "1px solid #FB7185",
      background: "#E11D48",
      color: "#FFFFFF",
      fontWeight: "600",
      fontSize: "13px",
      cursor: "pointer",
      whiteSpace: "nowrap",
      fontFamily: "Roboto, Arial, sans-serif",
    });

    btn.addEventListener("click", () => handleQuickLaunch(btn));
    actionsBar.appendChild(btn);
  }

  let scheduledCheck = null;
  function scheduleEnsureButton() {
    if (!window.location.pathname.startsWith("/watch")) return;
    if (document.getElementById(BTN_ID)) return;
    if (scheduledCheck !== null) return;
    scheduledCheck = setTimeout(() => {
      scheduledCheck = null;
      ensureButton();
    }, 250);
  }

  window.addEventListener("yt-navigate-finish", () => {
    setTimeout(ensureButton, 600);
  });
  const observer = new MutationObserver(scheduleEnsureButton);
  observer.observe(document.documentElement, { childList: true, subtree: true });
  setTimeout(ensureButton, 1000);
})();
