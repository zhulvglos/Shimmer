import { useEffect, useEffectEvent, useRef, useState } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { register, unregister } from "@tauri-apps/plugin-global-shortcut";
import { GLOBAL_SHORTCUTS, shortcutFor, validGlobalShortcut, type GlobalShortcut, type ShortcutSettings } from "./shortcuts";

export const globalCaptureEvent = "shimmer-capture-global-shortcut";

export function useGlobalShortcuts(initial: ShortcutSettings, runAction: (id: GlobalShortcut) => void) {
  const available = isTauri() && /Windows/.test(navigator.userAgent);
  const registered = useRef(new Map<GlobalShortcut, string>());
  const serialized = useRef(Promise.resolve());
  const [issues, setIssues] = useState<Partial<Record<GlobalShortcut, string>>>({});
  const dispatch = useEffectEvent((id: GlobalShortcut, combo: string) => {
    const capture = new CustomEvent<string>(globalCaptureEvent, { detail: combo, cancelable: true });
    if (window.dispatchEvent(capture)) runAction(id);
  });

  function enqueue<T>(operation: () => Promise<T>) {
    const next = serialized.current.then(operation);
    serialized.current = next.then(() => {}, () => {});
    return next;
  }

  async function replace(id: GlobalShortcut, combo: string) {
    if (!validGlobalShortcut(combo)) return "请选择带 Ctrl、Alt 或 Win 的组合键，或使用功能键";
    if (!available) return undefined;
    return enqueue(async () => {
      const previous = registered.current.get(id);
      if (previous === combo) return undefined;
      try {
        await register(combo.replace("Meta+", "Super+"), ({ state }) => {
          if (state === "Pressed" && registered.current.get(id) === combo) dispatch(id, combo);
        });
      } catch {
        return "Windows 无法注册此组合键，可能已被其他应用占用";
      }
      if (previous) {
        try { await unregister(previous.replace("Meta+", "Super+")); }
        catch {
          await unregister(combo.replace("Meta+", "Super+")).catch(() => {});
          return "无法替换现有组合键，请重试";
        }
      }
      registered.current.set(id, combo);
      setIssues((current) => ({ ...current, [id]: undefined }));
      return undefined;
    });
  }

  const registerInitial = useEffectEvent(async () => {
    await Promise.all((Object.keys(GLOBAL_SHORTCUTS) as GlobalShortcut[]).map(async (id) => {
      const error = await replace(id, shortcutFor(id, initial));
      if (error) setIssues((current) => ({ ...current, [id]: error }));
    }));
  });
  useEffect(() => {
    if (available) void registerInitial();
  }, [available]);

  return { available, issues, replace };
}
