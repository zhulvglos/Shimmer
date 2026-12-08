import { useState } from "react";
import { createPortal } from "react-dom";
import { CAL_MARKS, CAL_TERMS } from "./reminderDates";

const lunarFormat = new Intl.DateTimeFormat("en-US-u-ca-chinese", { day: "numeric", month: "numeric" });
const lunarDays = ["", "初一", "初二", "初三", "初四", "初五", "初六", "初七", "初八", "初九", "初十",
  "十一", "十二", "十三", "十四", "十五", "十六", "十七", "十八", "十九", "二十",
  "廿一", "廿二", "廿三", "廿四", "廿五", "廿六", "廿七", "廿八", "廿九", "三十"];
const lunarMonths = ["", "正月", "二月", "三月", "四月", "五月", "六月", "七月", "八月", "九月", "十月", "冬月", "腊月"];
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
  const parts = lunarFormat.formatToParts(date);
  const day = Number(parts.find((part) => part.type === "day")?.value);
  const month = parts.find((part) => part.type === "month")?.value ?? "";
  return day === 1 ? (month.includes("bis") ? "闰" : "") + (lunarMonths[parseInt(month, 10)] ?? "") : lunarDays[day];
}

export function ReminderCalendar({ timestamp, close, save }: {
  timestamp?: number;
  close: () => void;
  save: (timestamp?: number) => void;
}) {
  const [selected, setSelected] = useState(() => timestamp === undefined ? new Date() : new Date(timestamp));
  const [month, setMonth] = useState(() => new Date(selected.getFullYear(), selected.getMonth(), 1));
  const [hour, setHour] = useState(timestamp === undefined ? 9 : selected.getHours());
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
      <footer className="reminder-foot">
        <Icon name="time" />
        <select aria-label="小时" value={hour} onChange={(event) => setHour(Number(event.target.value))}>
          {Array.from({ length: 24 }, (_, value) => <option key={value} value={value}>{padded(value)}</option>)}
        </select>
        <b aria-hidden="true">:</b>
        <select aria-label="分钟" value={minute} onChange={(event) => setMinute(Number(event.target.value))}>
          {Array.from({ length: 60 }, (_, value) => <option key={value} value={value}>{padded(value)}</option>)}
        </select>
        {timestamp !== undefined && <button type="button" className="reminder-clear" aria-label="清除提醒" onClick={() => save()}><Icon name="clear" /></button>}
        <button type="button" className="reminder-ok" aria-label="保存提醒" onClick={() => {
          save(new Date(selected.getFullYear(), selected.getMonth(), selected.getDate(), hour, minute).getTime());
        }}><Icon name="confirm" /></button>
      </footer>
    </section>
  </div>, document.querySelector(".app-shell") ?? document.body);
}
