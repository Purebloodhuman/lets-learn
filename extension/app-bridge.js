// Runs on the Let's Learn web app origin (localhost / 127.0.0.1).
// Announces extension presence and delivers pending YouTube captions safely via postMessage.

(function () {
  function announcePresence() {
    window.postMessage({ type: "LETS_LEARN_EXT_HELLO" }, "*");
  }

  function deliverPendingIfAny() {
    chrome.runtime.sendMessage({ type: "GET_PENDING_IMPORT" }, (res) => {
      if (chrome.runtime.lastError || !res?.payload) return;
      window.postMessage(
        {
          type: "LETS_LEARN_YT_IMPORT",
          payload: res.payload,
        },
        "*"
      );
    });
  }

  window.addEventListener("message", (event) => {
    if (event.source !== window || !event.data || typeof event.data !== "object") return;

    if (event.data.type === "LETS_LEARN_APP_READY") {
      announcePresence();
      deliverPendingIfAny();
    } else if (event.data.type === "LETS_LEARN_YT_IMPORT_ACK") {
      chrome.runtime.sendMessage({ type: "CLEAR_PENDING_IMPORT" });
    }
  });

  announcePresence();
  deliverPendingIfAny();
})();
