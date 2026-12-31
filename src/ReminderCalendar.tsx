import { useEffect, useRef, useState } from "react";
import { Solar } from "lunar-typescript";
import { createPortal } from "react-dom";
import { CAL_MARKS, CAL_TERMS } from "./reminderDates";

const padded = (value: number) => String(value).padStart(2, "0");
const dateKey = (d: Date) => `${d.getFullYear()}-${padded(d.getMonth() + 1)}-${padded(d.getDate())}`;
const weekdays = ["一", "二", "三", "四", "五", "六", "日"];
const icons = {
  prev: "m14 5-7 7 7 7",
  next: "m10 5 7 7-7 7",
  today: "M12 3a9 9 0 1 0 0 18 9 9 0 1 0 0-18Zm0 8v2m-1-1h2",
  close: "m6 6 12 12m0-12L6 18",
  time: "M12 3a9 9 0 1 0 0 18 9 9 0 1 0 0-18Zm0 4v5l4 2",
  clear: "M4 7h16m-9-3h2m-7 3 1 13h10l1-13m-8 3v6m4-6v6",
  confirm: "m5 12 5 5L20 7",
};

function Icon({ name }: { name: keyof typeof icons }) {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={icons[name]} /></svg>;
}

function lunarLabel(date: Date) {
  // ICU's astronomical calendar can differ from China's published civil dates.
  const lunar = Solar.fromYmd(date.getFullYear(), date.getMonth() + 1, date.getDate()).getLunar();
  return lunar.getDay() === 1 ? `${lunar.getMonthInChinese()}月` : lunar.getDayInChinese();
}

// Hour/minute are adjusted in place: click to focus, then scroll the mouse
// wheel (or use arrow keys / type digits) to change the number. No dropdown.
function TimeField({ label, value, max, onChange }: {
  label: string;
  value: number;
  max: number;
  onChange: (value: number) => void;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  const state = useRef({ value, max, onChange, typed: "", typedAt: 0 });
  state.current = { value, max, onChange, typed: state.current.typed, typedAt: state.current.typedAt };
  const step = (delta: number) => {
    const { value: current, max: limit, onChange: apply } = state.current;
    apply(((current + delta) % (limit + 1) + limit + 1) % (limit + 1));
  };
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    let accumulated = 0;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      element.focus();
      accumulated += event.deltaMode === 0 ? event.deltaY : event.deltaY * 40;
      const steps = Math.trunc(accumulated / 60);
      if (steps !== 0) {
        accumulated -= steps * 60;
        step(-steps); // wheel up increases, wheel down decreases
      }
    };
    element.addEventListener("wheel", onWheel, { passive: false });
    return () => element.removeEventListener("wheel", onWheel);
  }, []);
  return <button ref={ref} type="button" className="reminder-time-value"
    aria-label={`${label} ${padded(value)}，点击后滚动鼠标滚轮调整`}
    title="点击后滚动滚轮调整"
    onKeyDown={(event) => {
      if (event.key === "ArrowUp") { event.preventDefault(); step(1); }
      else if (event.key === "ArrowDown") { event.preventDefault(); step(-1); }
      else if (/^\d$/.test(event.key)) {
        event.preventDefault();
        const now = Date.now();
        const typed = now - state.current.typedAt > 1200 ? event.key : (state.current.typed + event.key).slice(-2);
        state.current.typed = typed;
        state.current.typedAt = now;
        onChange(Math.min(max, Number(typed)));
      }
    }}>{padded(value)}</button>;
}

export function ReminderCalendar({ timestamp, close, save }: {
  timestamp?: number;
  close: () => void;
  save: (timestamp?: number) => void;
}) {
  const [selected, setSelected] = useState(() => timestamp === undefined ? new Date() : new Date(timestamp));
  const [month, setMonth] = useState(() => new Date(selected.getFullYear(), selected.getMonth(), 1));
  const [hour, setHour] = useState(timestamp === undefined ? 9 : selected.getHours());
  const [invalidTime, setInvalidTime] = useState<number>();
  const [minute, setMinute] = useState(timestamp === undefined ? 0 : selected.getMinutes());
  const year = month.getFullYear();
  const monthIndex = month.getMonth();
  const start = 1 - (month.getDay() + 6) % 7;
  const today = dateKey(new Date());
  const firstYear = Math.min(2024, year);
  const lastYear = Math.max(2028, year);
  const jump = (date: Date) => {
    setSelected(date);
    setMonth(new Date(date.getFullYear(), date.getMonth(), 1));
  };
  const deadline = new Date(selected.getFullYear(), selected.getMonth(), selected.getDate(), hour, minute).getTime();
  return createPortal(<div className="modal-overlay reminder-overlay" onClick={close} onKeyDown={(event) => {
    if (event.key === "Escape") { event.stopPropagation(); close(); }
  }}>
    <section className="reminder-dialog" role="dialog" aria-modal="true" aria-label="提醒日历" onClick={(event) => event.stopPropagation()}>
      <header className="reminder-head">
        <button type="button" aria-label="上个月" onClick={() => setMonth(new Date(year, monthIndex - 1, 1))}><Icon name="prev" /></button>
        <select aria-label="年份" value={year} onChange={(event) => setMonth(new Date(Number(event.target.value), monthIndex, 1))}>
          {Array.from({ length: lastYear - firstYear + 1 }, (_, index) => firstYear + index).map((value) => <option key={value} value={value}>{value}年</option>)}
        </select>
        <select aria-label="月份" value={monthIndex} onChange={(event) => setMonth(new Date(year, Number(event.target.value), 1))}>
          {Array.from({ length: 12 }, (_, index) => <option key={index} value={index}>{index + 1}月</option>)}
        </select>
        <button type="button" aria-label="下个月" onClick={() => setMonth(new Date(year, monthIndex + 1, 1))}><Icon name="next" /></button>
        <button type="button" className="reminder-today" aria-label="回到今天" onClick={() => jump(new Date())}><Icon name="today" /></button>
        <button type="button" autoFocus aria-label="关闭提醒日历" onClick={close}><Icon name="close" /></button>
      </header>
      <div className="reminder-week" aria-hidden="true">{weekdays.map((name, index) => <span key={name} className={index >= 5 ? "weekend" : ""}>{name}</span>)}</div>
      <div className="reminder-grid">
        {Array.from({ length: 42 }, (_, index) => {
          const date = new Date(year, monthIndex, start + index);
          const key = dateKey(date);
          const mark = CAL_MARKS[key];
          const term = CAL_TERMS[key];
          const label = mark?.[0] ?? term ?? lunarLabel(date);
          const active = dateKey(selected) === key;
          return <button key={key} type="button" className={["reminder-day", index % 7 >= 5 && "weekend",
            date.getMonth() !== monthIndex && "other", key === today && "today", active && "selected",
            mark ? mark[1] : term && "term"].filter(Boolean).join(" ")}
            aria-label={`${date.getMonth() + 1}月${date.getDate()}日 ${label ?? ""}`.trim()} aria-pressed={active}
            onClick={() => jump(date)}><strong>{date.getDate()}</strong><small>{label}</small></button>;
        })}
      </div>
      {invalidTime === deadline && <div role="alert" className="reminder-time-error">请选择晚于当前时间的提醒时间</div>}
      <footer className="reminder-foot">
        <Icon name="time" />
        <TimeField label="小时" value={hour} max={23} onChange={setHour} />
        <b aria-hidden="true">:</b>
        <TimeField label="分钟" value={minute} max={59} onChange={setMinute} />
        {timestamp !== undefined && <button type="button" className="reminder-clear" aria-label="清除提醒" onClick={() => save()}><Icon name="clear" /></button>}
        <button type="button" className="reminder-ok" aria-label="保存提醒" onClick={() => {
          if (deadline <= Date.now()) { setInvalidTime(deadline); return; }
          save(deadline);
        }}><Icon name="confirm" /></button>
      </footer>
    </section>
  </div>, document.querySelector(".app-shell") ?? document.body);
}
