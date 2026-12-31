type Entry = {
  id: string; reminderAt?: number; deletedAt?: number;
  lines: { text: string; done: boolean }[];
};

export type Alarm = { key: string; id: string; title: string; at: number };

export function planAlarms<T extends Entry>(
  cards: T[], scope: string, startedAt: number, dismissed: ReadonlySet<string>, titleOf: (card: T) => string,
): Alarm[] {
  const alarms: Alarm[] = [];
  for (const card of cards) {
    const at = card.reminderAt;
    if (card.deletedAt || at == null || !Number.isSafeInteger(at) || at < startedAt) continue;
    const tasks = card.lines.filter(line => line.text.trim());
    if (tasks.length && tasks.every(line => line.done)) continue;
    const key = JSON.stringify([scope, card.id, at]);
    if (!dismissed.has(key)) alarms.push({ key, id: card.id, title: titleOf(card), at });
  }
  return alarms.sort((a,b) => a.at - b.at || a.id.localeCompare(b.id));
}

export function surface(focused: boolean, visible: boolean, minimized: boolean, docked: boolean) {
  return focused && visible && !minimized && !docked ? "bar" : "popup";
}
