import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";

const output = process.env.RUNNER_TEMP + "/shimmer-ui-check";
const tabsUrl = "http://127.0.0.1:9331/json/list";
const sessions = [];
let lastTargetStatus = "No response";

async function waitFor(test, message) {
  const deadline = Date.now() + 15000;
  do {
    const value = await test();
    if (value) return value;
    await delay(150);
  } while (Date.now() < deadline);
  throw new Error(message);
}

async function targets() {
  try {
    const response = await fetch(tabsUrl, { signal: AbortSignal.timeout(1500) });
    if (!response.ok) { lastTargetStatus = `HTTP ${response.status}`; return []; }
    const result = await response.json();
    lastTargetStatus = JSON.stringify(result.map(({ type, url }) => ({ type, url })));
    return result;
  } catch (error) {
    lastTargetStatus = error.cause?.code ?? error.message;
    return [];
  }
}

async function connect(marker) {
  let target;
  try {
    target = await waitFor(async () => (await targets()).find((entry) =>
      entry.webSocketDebuggerUrl && (marker ? entry.url.includes(marker) : !entry.url.includes("cardWindow="))
      && !entry.url.startsWith("about:")), `WebView2 target did not appear: ${marker ?? "main"}`);
  } catch (error) {
    throw new Error(`${error.message}. Last response: ${lastTargetStatus}`);
  }
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  sessions.push(socket);
  await new Promise((resolve, reject) => {
    socket.addEventListener("open", resolve, { once: true });
    socket.addEventListener("error", reject, { once: true });
  });
  let sequence = 0;
  const pending = new Map();
  socket.addEventListener("message", ({ data }) => {
    const packet = JSON.parse(data);
    const listener = pending.get(packet.id);
    if (!listener) return;
    pending.delete(packet.id);
    if (packet.error) listener.reject(new Error(packet.error.message));
    else listener.resolve(packet.result);
  });
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++sequence;
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`Timed out: ${method}`)); }, 8000);
    pending.set(id, {
      resolve: (value) => { clearTimeout(timer); resolve(value); },
      reject: (error) => { clearTimeout(timer); reject(error); },
    });
    socket.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async (expression) => {
    const result = await send("Runtime.evaluate", { expression, returnByValue: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
    return result.result.value;
  };
  return { send, evaluate };
}

async function present(view, selector) {
  await waitFor(() => view.evaluate(`!!document.querySelector(${JSON.stringify(selector)})`), `Missing ${selector}`);
}

async function click(view, selector) {
  await present(view, selector);
  await view.evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
}

async function fill(view, selector, value) {
  await present(view, selector);
  await view.evaluate(`(() => {
    const input = document.querySelector(${JSON.stringify(selector)});
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, ${JSON.stringify(value)});
    input.dispatchEvent(new Event("input", { bubbles: true }));
  })()`);
}

async function screenshot(view, name) {
  const { data } = await view.send("Page.captureScreenshot", { format: "png" });
  await writeFile(`${output}/${name}.png`, Buffer.from(data, "base64"));
}

try {
  await mkdir(output, { recursive: true });
  const main = await connect();
  if (process.argv.includes("--after-restart")) {
    await click(main, '[aria-label="便签"]');
    await waitFor(() => main.evaluate('document.querySelector(".local-card-open")?.textContent.includes("Windows 本地保存验收")'), "Memo was missing after restarting the installed app");
    await click(main, '[aria-label="笔记"]');
    await click(main, ".local-card-open");
    await waitFor(() => main.evaluate('document.querySelector(\'[aria-label="笔记正文"]\')?.textContent.includes("笔记正文仍然在")'), "Note was missing after restarting the installed app");
    console.log("Both cards were available after closing and restarting the Windows app.");
  } else {
    await present(main, ".boot-welcome");
    await click(main, ".boot-welcome .boot-option:nth-of-type(2)");
    await click(main, ".boot-local .boot-option");
    await click(main, ".boot-new .boot-primary");
    await fill(main, '[aria-label="便签标题"]', "Windows 本地保存验收");
    await fill(main, '.cktxt', "安装后可以重开");
    await waitFor(() => main.evaluate('document.querySelector(".local-card-actions [role=status]")?.textContent.includes("已保存")'), "Memo was not saved");
    await click(main, '[aria-label="收起卡片"]');
    await main.send("Page.reload");
    await waitFor(() => main.evaluate('document.querySelector(".local-card-open")?.textContent.includes("Windows 本地保存验收")'), "Memo did not return after reload");
    await click(main, ".local-card-open");
    assert.equal(await main.evaluate('document.querySelector(".cktxt").value'), "安装后可以重开");

    await click(main, '[aria-label="贴边"]');
    const edge = await connect("cardWindow=edge");
    await present(edge, ".card-edge-list button");
    await screenshot(edge, "windows-edge");
    await click(main, '[aria-label="笔记"]');
    await click(edge, ".card-edge-list button");
    await waitFor(() => main.evaluate('document.querySelector(".local-card-title")?.value === "Windows 本地保存验收"'), "The title strip did not reopen the memo in the main window");

    await click(main, '[aria-label="置顶浮贴"]');
    const float = await connect("cardWindow=float");
    await present(float, ".card-floating");
    assert.match(await float.evaluate('document.querySelector(".card-floating").textContent'), /Windows 本地保存验收.*安装后可以重开/s);
    await screenshot(float, "windows-floating");
    await click(float, '[aria-label="收回浮贴"]');
    await waitFor(async () => !(await targets()).some((entry) => entry.url.includes("cardWindow=float")), "Floating window did not close");
    await click(main, '[aria-label="取消贴边"]');
    await waitFor(async () => !(await targets()).some((entry) => entry.url.includes("cardWindow=edge")), "Edge window did not close");

    await click(main, '[aria-label="笔记"]');
    await click(main, '[aria-label="新建笔记"]');
    await fill(main, '[aria-label="笔记标题"]', "Windows 笔记保存验收");
    await present(main, '[aria-label="笔记正文"]');
    await main.evaluate('document.querySelector(\'[aria-label="笔记正文"]\').focus()');
    await main.send("Input.insertText", { text: "笔记正文仍然在" });
    await waitFor(() => main.evaluate('Object.keys(localStorage).filter(key => key.startsWith("shimmer.cards.v1:")).some(key => localStorage.getItem(key).includes("笔记正文仍然在"))'), "Note body was not saved");
    await click(main, '[aria-label="收起卡片"]');
    await main.send("Page.reload");
    await click(main, ".local-card-open");
    await waitFor(() => main.evaluate('document.querySelector(\'[aria-label="笔记正文"]\')?.textContent.includes("笔记正文仍然在")'), "Note body did not return after reload");

    await click(main, '[aria-label="设置"]');
    await present(main, ".settings-page");
    assert.equal(await main.evaluate('!!document.querySelector(".titlebar") && !!document.querySelector(".bottombar")'), true);
    await screenshot(main, "windows-settings");
    await click(main, '[aria-label="设置"]');
    await present(main, ".local-card-editor");
    console.log("Installed Windows app saved and reopened a memo and a note, opened and closed independent card windows, and preserved the bars in settings.");
  }
} finally {
  for (const socket of sessions) socket.close();
}
