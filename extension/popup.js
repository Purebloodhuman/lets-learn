const CEFR_LEVELS = ["A1", "A2", "B1", "B2", "C1", "C2"];
const DEFAULT_APP_URL = "http://localhost:3005";

let activeTabId = null;
let videoInfo = null;
let selectedCefr = "B1";

const statusBox = document.getElementById("status-box");
const videoCard = document.getElementById("video-card");
const videoTitleEl = document.getElementById("video-title");
const trackSelect = document.getElementById("track-select");
const cefrGrid = document.getElementById("cefr-grid");
const burmeseCheckbox = document.getElementById("burmese-checkbox");
const launchBtn = document.getElementById("launch-btn");
const appUrlInput = document.getElementById("app-url-input");

function setStatus(kind, text) {
  statusBox.className = `status ${kind}`;
  statusBox.textContent = text;
  statusBox.classList.remove("hidden");
}

function hideStatus() {
  statusBox.classList.add("hidden");
}

function renderCefrButtons() {
  cefrGrid.innerHTML = "";
  CEFR_LEVELS.forEach((lvl) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `cefr-btn${selectedCefr === lvl ? " active" : ""}`;
    btn.textContent = lvl;
    btn.addEventListener("click", () => {
      selectedCefr = lvl;
      chrome.storage.local.set({ cefrLevel: lvl });
      renderCefrButtons();
    });
    cefrGrid.appendChild(btn);
  });
}

async function init() {
  const stored = await chrome.storage.local.get(["cefrLevel", "appUrl", "includeBurmese"]);
  selectedCefr = stored.cefrLevel || "B1";
  appUrlInput.value = stored.appUrl || DEFAULT_APP_URL;
  burmeseCheckbox.checked = Boolean(stored.includeBurmese);
  renderCefrButtons();

  burmeseCheckbox.addEventListener("change", () => {
    chrome.storage.local.set({ includeBurmese: burmeseCheckbox.checked });
  });

  appUrlInput.addEventListener("change", () => {
    const cleaned = appUrlInput.value.trim().replace(/\/+$/, "") || DEFAULT_APP_URL;
    appUrlInput.value = cleaned;
    chrome.storage.local.set({ appUrl: cleaned });
  });

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || !tab.id || !tab.url || !tab.url.startsWith("https://www.youtube.com/")) {
    setStatus("info", "Open any YouTube video tab, then click this extension again.");
    return;
  }

  activeTabId = tab.id;

  chrome.tabs.sendMessage(activeTabId, { type: "GET_YT_INFO" }, (res) => {
    if (chrome.runtime.lastError || !res) {
      setStatus(
        "error",
        "Could not connect to the YouTube tab. Refresh the YouTube page once after installing the extension."
      );
      return;
    }

    if (res.error) {
      setStatus("error", res.error);
      return;
    }

    const supportedTracks = (res.tracks || []).filter((t) => t.supportedLang);
    if (supportedTracks.length === 0) {
      setStatus(
        "error",
        "No English, Chinese, or Japanese captions were found on this YouTube video."
      );
      return;
    }

    // Sort manual captions ahead of auto-generated captions
    supportedTracks.sort((a, b) => Number(a.isAuto) - Number(b.isAuto));

    videoInfo = { ...res, supportedTracks };
    hideStatus();
    videoCard.classList.remove("hidden");
    videoTitleEl.textContent = videoInfo.title;

    trackSelect.innerHTML = "";
    supportedTracks.forEach((track, idx) => {
      const opt = document.createElement("option");
      opt.value = String(idx);
      opt.textContent = `[${track.supportedLang.toUpperCase()}] ${track.name}${
        track.isAuto ? " (Auto)" : " (Manual)"
      }`;
      trackSelect.appendChild(opt);
    });
  });
}

launchBtn.addEventListener("click", () => {
  if (!videoInfo || activeTabId === null) return;
  const idx = Number(trackSelect.value);
  const track = videoInfo.supportedTracks[idx];
  if (!track) return;

  launchBtn.disabled = true;
  launchBtn.textContent = "Fetching captions...";
  setStatus("info", "Downloading captions directly via your browser...");

  chrome.tabs.sendMessage(
    activeTabId,
    {
      type: "FETCH_YT_CAPTIONS",
      baseUrl: track.baseUrl,
      languageCode: track.languageCode,
      vssId: track.vssId,
    },
    (res) => {
      if (chrome.runtime.lastError || !res || res.error || !res.cues?.length) {
        launchBtn.disabled = false;
        launchBtn.textContent = "Open in Let's Learn";
        setStatus("error", res?.error || "Failed to fetch captions from YouTube.");
        return;
      }

      const appUrl = appUrlInput.value.trim().replace(/\/+$/, "") || DEFAULT_APP_URL;
      const includeBurmese = Boolean(burmeseCheckbox.checked);
      chrome.storage.local.set({ appUrl, cefrLevel: selectedCefr, includeBurmese });

      chrome.runtime.sendMessage(
        {
          type: "HANDOFF_TO_APP",
          appUrl,
          payload: {
            videoId: videoInfo.videoId,
            title: videoInfo.title,
            sourceLang: track.supportedLang,
            trackLabel: `${track.name}${track.isAuto ? " (Auto)" : ""}`,
            cues: res.cues,
            cefrLevel: selectedCefr,
            includeBurmese,
          },
        },
        (handoff) => {
          if (handoff?.ok) {
            setStatus("ok", `Sent ${res.cues.length} subtitle lines to Let's Learn!`);
            setTimeout(() => window.close(), 500);
          } else {
            launchBtn.disabled = false;
            launchBtn.textContent = "Open in Let's Learn";
            setStatus("error", handoff?.error || "Failed to open Let's Learn tab.");
          }
        }
      );
    }
  );
});

void init();
