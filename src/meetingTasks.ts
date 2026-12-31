export interface Meeting {
  tasks: unknown[];
  unstructured?: boolean;
  truncated?: boolean;
  input?: number | null;
  output?: number | null;
  total?: number | null;
}
export type Draft = {
  key: string; title: string; owner: string; evidence: string;
  dueAt?: number; reminderAt?: number; checked: boolean;
  type?: "deadline" | "event" | "reminder";
};
export type MeetingSource = {
  recordingId: string; recordingName: string; taskKey: string;
  evidence: string; dueAt?: number; owner: string;
};
const two = (n: number) => String(n).padStart(2,"0");
export function recordingLocalTime(timestamp: number) {
  const date = new Date(timestamp);
  const zone = -date.getTimezoneOffset();
  return date.getFullYear()+"-"+two(date.getMonth()+1)+"-"+two(date.getDate())+"T"+
    two(date.getHours())+":"+two(date.getMinutes())+":"+two(date.getSeconds())+
    (zone < 0 ? "-" : "+")+two(Math.floor(Math.abs(zone)/60))+":"+two(Math.abs(zone)%60);
}

export function parseInstant(value: unknown) {
  if (typeof value !== "string") return;
  const parts = /^(\d{4}-\d\d-\d\d)T([01]\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?(Z|[+-](?:0\d|1[0-4]):[0-5]\d)$/.exec(value);
  if (!parts) return;
  const day = Date.parse(parts[1]+"T00:00:00Z");
  if (!Number.isFinite(day) || new Date(day).toISOString().slice(0,10) !== parts[1]) return;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : undefined;
}

const clean = (s: unknown) => typeof s === "string" ? s.trim() : "";
const norm = (s: string) => s.normalize("NFKC").toLowerCase().replace(/[\s，。！？、,!?；;]+/g,"");
export function taskKey(title: string, owner: string, dueAt?: number) {
  return JSON.stringify([norm(title), norm(owner), dueAt ?? null]);
}
export function suggestions(meeting: Meeting, words: string, now: number) {
  const seen = new Set<string>();
  const rows: Draft[] = [];
  const list = Array.isArray(meeting.tasks) ? meeting.tasks : [];
  const transcript = words.replace(/\s/g,"");
  if (!meeting.unstructured) for (const task of list.slice(0,60)) {
    if (!task || typeof task !== "object") continue;
    const value = task as Record<string, unknown>;
    const title = clean(value.title), evidence = clean(value.evidence), owner = clean(value.owner);
    if (!title || title.length > 200 || !evidence || evidence.length > 300 || owner.length > 80 ||
        !transcript.includes(evidence.replace(/\s/g,""))) continue;
    const kind = value.timeType;
    const type = kind === "deadline" || kind === "event" || kind === "reminder" ? kind : undefined;
    // No clock in the quote: never manufacture an alarm for "after work" or "next week".
    const hasClock = /(?:\d{1,2}[:：]\d{2}|[零〇一二两三四五六七八九十\d]+\s*[点时])/.test(evidence);
    const dueAt = type && hasClock ? parseInstant(value.dueAt) : undefined;
    const key = taskKey(title, owner, dueAt);
    if (seen.has(key)) continue;
    seen.add(key);
    const lead = type === "deadline" ? 30 : type === "event" ? 10 : 0;
    const proposed = dueAt == null ? undefined : dueAt - lead*60000;
    rows.push({key, title, owner, evidence, type, dueAt, checked:false,
      reminderAt: proposed != null && proposed > now ? proposed : undefined});
  }
  return {rows, skipped: list.length - rows.length};
}

export function selectedTasks(rows: Draft[], now: number) {
  const selected = rows.filter(row => row.checked);
  if (!selected.length) throw Error("请先选择待办");
  const seen = new Set<string>();
  for (const row of selected) {
    if (!row.title.trim()) throw Error("请填写待办内容");
    if (row.reminderAt != null && (!Number.isSafeInteger(row.reminderAt) || row.reminderAt <= now))
      throw Error("提醒时间已过，请修改或清除提醒");
    const key = taskKey(row.title, row.owner, row.dueAt);
    if (seen.has(key)) throw Error("有重复待办，请取消重复项");
    seen.add(key);
  }
  return selected;
}
