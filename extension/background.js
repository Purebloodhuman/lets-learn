// Service worker managing handoff between YouTube tabs and the Let's Learn web app.

const DEFAULT_APP_URL = "http://localhost:3005";

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type === "HANDOFF_TO_APP" && msg.payload) {
    const rawUrl = String(msg.appUrl || DEFAULT_APP_URL).trim().replace(/\/+$/, "");
    const baseStudioUrl = rawUrl.endsWith("/studio") ? rawUrl : `${rawUrl}/studio`;
    const targetUrl = `${baseStudioUrl}?source=extension&v=${encodeURIComponent(msg.payload.videoId)}`;

    chrome.storage.session
      .set({ pendingYouTubeImport: msg.payload })
      .then(() => chrome.tabs.create({ url: targetUrl }))
      .then(() => sendResponse({ ok: true }))
      .catch((err) => sendResponse({ ok: false, error: String(err) }));
    return true;
  }

  if (msg?.type === "GET_PENDING_IMPORT") {
    chrome.storage.session
      .get(["pendingYouTubeImport"])
      .then((res) => sendResponse({ payload: res.pendingYouTubeImport || null }))
      .catch(() => sendResponse({ payload: null }));
    return true;
  }

  if (msg?.type === "CLEAR_PENDING_IMPORT") {
    chrome.storage.session
      .remove(["pendingYouTubeImport"])
      .then(() => sendResponse({ ok: true }))
      .catch(() => sendResponse({ ok: false }));
    return true;
  }
});
