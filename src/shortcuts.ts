export const GLOBAL_SHORTCUTS = {
  "rec-toggle": "Ctrl+Alt+R",
  "rec-stop": "Ctrl+Alt+S",
  "new-memo": "Ctrl+Alt+B",
  "new-note": "Ctrl+Alt+N",
  search: "Ctrl+Alt+F",
  popup: "Ctrl+Alt+Q",
  minimize: "Ctrl+Alt+M",
} as const;

export type GlobalShortcut = keyof typeof GLOBAL_SHORTCUTS;
export type ShortcutSettings = Record<string, string>;
export const SHORTCUT_DEFAULTS: ShortcutSettings = {
  ...GLOBAL_SHORTCUTS,
  undo: "Ctrl+Z",
  redo: "Ctrl+Y",
  newline: "Enter",
  "save-note": "Ctrl+S",
  "tab-memos": "Ctrl+1",
  "tab-notes": "Ctrl+2",
  "tab-recording": "Ctrl+3",
  "tab-news": "Ctrl+4",
};
export const SHORTCUT_STORAGE = "shimmer.shortcuts";

export function isGlobalShortcut(id: string): id is GlobalShortcut {
  return Object.hasOwn(GLOBAL_SHORTCUTS, id);
}

export function comboOf(event: Pick<KeyboardEvent, "ctrlKey" | "altKey" | "shiftKey" | "metaKey" | "key">) {
  const { key } = event;
  if (!key || ["Control", "Alt", "Shift", "Meta", "AltGraph", "Unidentified", "Process", "Dead"].includes(key)) return null;
  const name = key === " " ? "Space" : key === "+" ? "Equal" : key.length === 1 ? key.toUpperCase() : key;
  return [event.ctrlKey && "Ctrl", event.altKey && "Alt", event.shiftKey && "Shift", event.metaKey && "Meta", name]
    .filter(Boolean).join("+");
}

export function readShortcuts(): ShortcutSettings {
  try { return JSON.parse(localStorage.getItem(SHORTCUT_STORAGE) ?? "null") ?? {}; }
  catch { return {}; }
}

export function shortcutFor(id: string, settings = readShortcuts()) {
  return settings[id] ?? SHORTCUT_DEFAULTS[id];
}

export function matchesShortcut(event: Parameters<typeof comboOf>[0], id: string) {
  const combo = comboOf(event);
  const selected = shortcutFor(id);
  return combo === selected || (id === "redo" && selected === "Ctrl+Y" && combo === "Ctrl+Shift+Z");
}

// Windows combinations need a modifier (or a function key) so ordinary typing is never captured system-wide.
export function validGlobalShortcut(combo: string) {
  const keys = combo.split("+");
  const key = keys.pop() ?? "";
  if (!/^(?:[A-Z0-9]|F(?:[1-9]|1[0-9]|2[0-4])|Space|Enter|Tab|Backspace|Delete|Insert|Home|End|PageUp|PageDown|Arrow(?:Up|Down|Left|Right))$/.test(key)) return false;
  return /^(?:F[0-9]+)$/.test(key) || keys.some((modifier) => modifier === "Ctrl" || modifier === "Alt" || modifier === "Meta");
}

export function remapTextHistory(event: {
  key: string; ctrlKey: boolean; altKey: boolean; shiftKey: boolean; metaKey: boolean;
  target: EventTarget | null; defaultPrevented: boolean; preventDefault: () => void;
}) {
  if (event.defaultPrevented || !(event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) ||
      event.target.readOnly || event.target.disabled) return;
  const history = ["undo", "redo"].find((id) => matchesShortcut(event, id));
  if (!history || shortcutFor(history) === SHORTCUT_DEFAULTS[history]) return;
  event.preventDefault();
  document.execCommand(history);
}
