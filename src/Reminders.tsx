import { useEffect, useMemo, useRef, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { emitTo } from "@tauri-apps/api/event";
import { getCurrentWebviewWindow, WebviewWindow } from "@tauri-apps/api/webviewWindow";
import { primaryMonitor, PhysicalPosition } from "@tauri-apps/api/window";
import { type LocalCard, cardTitle } from "./cardStore";
import { type Alarm, planAlarms, surface } from "./reminderPlan";
import "./reminders.css";

const label = "shimmer-reminder";
const launched = Math.floor(performance.timeOrigin);
const desktop = isTauri() && /Windows/.test(navigator.userAgent);
type Action = { type: "open" | "dismiss"; key: string };
type State = { items: Alarm[]; act: (action: Action) => void };
const clock = new Intl.DateTimeFormat("zh-CN", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

function Bell() {
  return <svg className="alarm-bell" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
    <path d="M5 10a7 7 0 0 1 14 0c0 5 2 5 2 7H3c0-2 2-2 2-7ZM10 20q2 3 4 0"/>
  </svg>;
}

function AlarmRows({items, act}: State) {
  return <div className="alarm-rows">{items.map(item => <div className="alarm-row" key={item.key}>
    <button type="button" className="alarm-open" aria-label={"查看提醒 " + item.title} title={item.title}
      onClick={() => act({type:"open", key:item.key})}>
      <time>{clock.format(item.at)}</time><span>{item.title}</span>
    </button>
    <button type="button" className="alarm-dismiss" aria-label={"关闭提醒 " + item.title}
      onClick={() => act({type:"dismiss", key:item.key})}>×</button>
  </div>)}</div>;
}

export function AlarmBar({items, act}: State) {
  const [expanded, setExpanded] = useState(false);
  if (!items.length) return null;
  const single = items.length === 1;
  const title = single ? items[0].title : items.length + " 条提醒";
  return <div className="alarm-bar" role="alert">
    <button type="button" className="alarm-open" aria-label={"查看提醒 " + title} title={title}
      onClick={() => single ? act({type:"open", key:items[0].key}) : setExpanded(!expanded)}>
      <Bell/><span>{title}</span>
    </button>
    {single && <button type="button" className="alarm-dismiss" aria-label={"关闭提醒 " + title}
      onClick={() => act({type:"dismiss", key:items[0].key})}>×</button>}
    {!single && expanded && <div className="alarm-list">
      <AlarmRows items={items} act={action => { if (action.type === "open") setExpanded(false); act(action); }}/>
    </div>}
  </div>;
}

export function AlarmWindow() {
  const [items, setItems] = useState<Alarm[]>([]);
  useEffect(() => {
    const win = getCurrentWebviewWindow();
    let alive = true;
    const listener = win.listen<Alarm[]>("alarm-content", event => setItems(event.payload));
    void listener.then(() => { if (alive) void emitTo("main", "alarm-ready"); });
    return () => { alive = false; void listener.then(off => off()); };
  }, []);
  return <section className="alarm-window" role="alert">
    <strong><Bell/>闪念提醒</strong>
    <AlarmRows items={items} act={action => void emitTo("main", "alarm-action", action)}/>
  </section>;
}

export function useAlarms(cards: LocalCard[], scope: string, enabled: boolean,
  open: (id:string) => void, notice: (message:string) => void): State {
  const [dismissed, setDismissed] = useState(() => new Set<string>());
  const [now, setNow] = useState(launched);
  const plan = useMemo(() => desktop && enabled
    ? planAlarms(cards, scope, launched, dismissed, cardTitle) : [], [cards, scope, enabled, dismissed]);
  const at = plan[0]?.at ?? null;
  const items = plan.filter(item => item.at <= now);
  const act = (action: Action) => {
    const item = items.find(row => row.key === action.key);
    if (!item) return;
    if (action.type === "open") open(item.id);
    if (action.type === "dismiss") setDismissed(prev => new Set(prev).add(item.key));
  };
  const latest = useRef({items, act, plan});
  latest.current = {items, act, plan};
  const update = useRef<() => void>(() => {});
  const queue = useRef(Promise.resolve());
  useEffect(() => {
    if (!desktop) return;
    let cancelled = false;
    let retry = 0;
    const arm = () => {
      queue.current = queue.current.then(async () => {
        if (!cancelled) await invoke("arm_reminder", {at});
      }).catch(() => {
        if (cancelled) return;
        notice("提醒时钟连接失败，正在重试");
        retry = window.setTimeout(arm, 3000);
      });
    };
    arm();
    return () => { cancelled = true; clearTimeout(retry); };
  }, [at, notice]);

  useEffect(() => {
    if (!desktop) return;
    const main = getCurrentWebviewWindow();
    let popup: WebviewWindow | null = null;
    let ready = false, shown = false, busy = false, dirty = false, stopped = false;
    let sent = "";
    const refresh = async () => {
      if (stopped) return;
      if (busy) { dirty = true; return; }
      busy = true;
      try {
        const background = latest.current.items.length && surface(await main.isFocused(), await main.isVisible(),
          await main.isMinimized(), !!document.documentElement.dataset.dockedEdge) === "popup";
        if (stopped) return;
        const rows = latest.current.items;
        if (!background || !rows.length) {
          if (popup && ready && shown) {
            await popup.hide();
            shown = false;
            sent = "";
            await emitTo(label, "alarm-content", []);
          }
          return;
        }
        if (!popup) {
          const win = new WebviewWindow(label, {
            title: "闪念提醒", url: "index.html?cardWindow=alarm",
            width: 338, height: 144, visible: false, focus: false, focusable: false,
            decorations: false, resizable: false, alwaysOnTop: true, skipTaskbar: true,
          });
          popup = win;
          void win.once("tauri://error", () => {
            popup = null; ready = false; shown = false;
            notice("提醒窗口创建失败，请打开闪念查看");
          });
          void win.once("tauri://destroyed", () => {
            if (popup === win) { popup = null; ready = false; shown = false; sent = ""; }
          });
        }
        if (!ready) return;
        const content = JSON.stringify(rows);
        if (content !== sent) {
          await emitTo(label, "alarm-content", rows);
          sent = content;
        }
        if (!shown) {
          const monitor = await primaryMonitor().catch(() => null);
          if (monitor) {
            const {workArea: area, scaleFactor: scale} = monitor;
            const right = area.position.x + area.size.width;
            const bottom = area.position.y + area.size.height;
            await popup.setPosition(new PhysicalPosition(
              Math.round(right - 354 * scale), Math.round(bottom - 160 * scale),
            )).catch(error => console.error("定位提醒窗口失败", error));
          }
          await popup.show();
          shown = true;
        }
      } catch (error) {
        console.error("显示提醒失败", error);
      } finally {
        busy = false;
        if (dirty) { dirty = false; void refresh(); }
      }
    };
    const listeners = [
      main.listen<number>("shimmer-alarm-tick", e => {
        if (stopped) return;
        const rows = latest.current.items;
        if (!rows.length || rows.length !== latest.current.plan.filter(row => row.at <= e.payload).length) setNow(e.payload);
        void refresh();
      }),
      main.listen("alarm-ready", () => { ready = true; sent = ""; void refresh(); }),
      main.listen<Action>("alarm-action", e => { if (!stopped) latest.current.act(e.payload); }),
      main.onFocusChanged(() => void refresh()),
    ];
    update.current = refresh;
    return () => {
      stopped = true;
      update.current = () => {};
      listeners.forEach(p => void p.then(off => off()));
      void popup?.close();
    };
  }, [notice]);
  const content = JSON.stringify(items);
  useEffect(() => { void update.current(); }, [content]);
  return {items, act};
}
