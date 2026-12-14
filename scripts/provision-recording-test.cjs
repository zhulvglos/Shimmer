async function main() {
  const response = await fetch("http://127.0.0.1:19346/json/list");
  const tabs = await response.json();
  const tab = tabs.find((item) => item.type === "page" && item.url.includes("tauri.localhost"));
  if (!tab) throw new Error("Shimmer's packaged WebView debug target was not found.");
  const socket = new WebSocket(tab.webSocketDebuggerUrl);
  try {
    await new Promise((resolve, reject) => {
      socket.addEventListener("open", resolve, { once: true });
      socket.addEventListener("error", reject, { once: true });
    });
    let id = 0;
    async function send(method, params) {
      return new Promise((resolve, reject) => {
        const requestId = ++id;
        const receive = (event) => {
          const message = JSON.parse(event.data);
          if (message.id !== requestId) return;
          socket.removeEventListener("message", receive);
          if (message.error) reject(new Error(message.error.message));
          else resolve(message.result);
        };
        socket.addEventListener("message", receive);
        socket.send(JSON.stringify({ id: requestId, method, params }));
      });
    }
    if (process.argv[2] === "pin-diagnostics") {
      const enabled = process.argv[3] === "true";
      const result = await send("Runtime.evaluate", {
        expression: `(async () => {
          const label = ${JSON.stringify(enabled ? "置顶窗口" : "取消置顶")};
          document.querySelector('button[aria-label="' + label + '"]')?.click();
          await new Promise(resolve => setTimeout(resolve, 400));
          const expected = ${JSON.stringify(enabled ? "取消置顶" : "置顶窗口")};
          return { changed: !!document.querySelector('button[aria-label="' + expected + '"]'),
            feedback: document.querySelector(".toast")?.textContent?.trim() };
        })()`,
        awaitPromise: true, returnByValue: true,
      });
      console.log(JSON.stringify(result.result.value));
      return;
    }
    await send("Browser.grantPermissions", { origin: new URL(tab.url).origin, permissions: ["audioCapture"] });
    const state = await send("Runtime.evaluate", {
      expression: `JSON.stringify({ secure: isSecureContext, media: !!navigator.mediaDevices,
        webm: MediaRecorder.isTypeSupported("audio/webm;codecs=opus") })`, returnByValue: true,
    });
    console.log("Packaged WebView recording support:", state.result.value);
  } finally {
    socket.close();
  }
}

const timeout = setTimeout(() => { console.error("WebView microphone provisioning timed out."); process.exit(1); }, 12000);
main().catch((error) => { console.error(error.message); process.exitCode = 1; }).finally(() => clearTimeout(timeout));
