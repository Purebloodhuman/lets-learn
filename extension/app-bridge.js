// Runs on localhost / 127.0.0.1 / *.vercel.app, but only activates on the exact origin configured
// as the user's Let's Learn App URL (default http://localhost:3005).
// Uses window.location.origin (never "*") and only delivers pending YouTube imports
// to tabs opened with ?source=extension so unrelated tabs never hijack a handoff.

(function () {
  const DEFAULT_APP_URL = "http://localhost:3005";

  function resolveConfiguredOrigin(appUrl) {
    try {
      return new URL(String(appUrl || DEFAULT_APP_URL)).origin;
    } catch {
      return DEFAULT_APP_URL;
    }
  }

  chrome.storage.local.get(["appUrl"], (stored) => {
    const allowedOrigin = resolveConfiguredOrigin(stored?.appUrl);
    if (window.location.origin !== allowedOrigin) {
      return;
    }

    const targetOrigin = window.location.origin;

    function isExtensionHandoffTab() {
      try {
        const params = new URLSearchParams(window.location.search);
        return params.get("source") === "extension";
      } catch {
        return false;
      }
    }

    function announcePresence() {
      window.postMessage({ type: "LETS_LEARN_EXT_HELLO" }, targetOrigin);
    }

    function deliverPendingIfAny() {
      if (!isExtensionHandoffTab()) return;
      chrome.runtime.sendMessage({ type: "GET_PENDING_IMPORT" }, (res) => {
        if (chrome.runtime.lastError || !res?.payload) return;
        window.postMessage(
          {
            type: "LETS_LEARN_YT_IMPORT",
            payload: res.payload,
          },
          targetOrigin
        );
      });
    }

    window.addEventListener("message", (event) => {
      if (
        event.source !== window ||
        event.origin !== targetOrigin ||
        !event.data ||
        typeof event.data !== "object"
      ) {
        return;
      }

      if (event.data.type === "LETS_LEARN_APP_READY") {
        announcePresence();
        deliverPendingIfAny();
      } else if (event.data.type === "LETS_LEARN_YT_IMPORT_ACK") {
        chrome.runtime.sendMessage({ type: "CLEAR_PENDING_IMPORT" });
      }
    });

    announcePresence();
    deliverPendingIfAny();
  });
})();
