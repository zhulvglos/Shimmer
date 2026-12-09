import { useEffect, useState } from "react";

type Device = { id: string; label: string; virtual?: boolean };
type Session = { startedAt: number | null; elapsed: number };

const wave = [6, 13, 25, 20, 14, 34, 9, 28, 16, 32, 11, 29, 45, 35, 43, 22, 34, 17, 28, 12, 24, 10, 15, 6, 14, 9, 10, 12, 21, 12, 19, 10, 15, 7];

export function useRecordingPreview() {
  const [session, setSession] = useState<Session | null>(null);
  const [now, setNow] = useState(0);
  const startedAt = session?.startedAt;
  useEffect(() => {
    if (startedAt == null) return;
    const timer = window.setInterval(() => setNow(Date.now()), 125);
    return () => window.clearInterval(timer);
  }, [startedAt]);
  const elapsed = session ? session.elapsed + (startedAt == null ? 0 : Math.max(0, now - startedAt)) : 0;
  const seconds = Math.floor(elapsed / 1000);
  return {
    active: session !== null,
    paused: session !== null && startedAt === null,
    time: `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`,
    toggle: () => {
      const timestamp = Date.now();
      setNow(timestamp);
      setSession((current) => {
        if (!current) return { startedAt: timestamp, elapsed: 0 };
        if (current.startedAt === null) return { ...current, startedAt: timestamp };
        return { startedAt: null, elapsed: current.elapsed + timestamp - current.startedAt };
      });
    },
    end: () => setSession(null),
  };
}

export function RecordingPreview({ recording, mic, devices, onMic, icon, compact, onEnd }: {
  recording: ReturnType<typeof useRecordingPreview>;
  mic: string;
  devices: Device[];
  onMic: (id: string) => void;
  icon: React.ReactNode;
  compact: boolean;
  onEnd: (canceled: boolean) => void;
}) {
  const [choosingMic, setChoosingMic] = useState(false);
  const [cancelTime, setCancelTime] = useState<string | null>(null);
  const { active, paused, time, toggle } = recording;
  if (!active) return null;
  const actions = <div className="rec-actions">
    <button type="button" onClick={toggle}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
      {paused ? <path d="m9 5 11 7-11 7Z" fill="currentColor" stroke="none" /> : <path d="M9 5v14m6-14v14" />}
    </svg>{paused ? "继续" : "暂停"}</button>
    <button type="button" className="rec-stop" onClick={() => onEnd(false)}><svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2" /></svg>停止</button>
    <button type="button" className="rec-cancel" onClick={() => setCancelTime(time)}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg>取消</button>
  </div>;
  const confirmation = cancelTime !== null && <div className="modal-overlay rec-discard-overlay" onClick={() => setCancelTime(null)}
    onKeyDown={(event) => { if (event.key === "Escape") setCancelTime(null); }}>
    <div className="modal-box rec-discard" role="alertdialog" aria-modal="true" aria-labelledby="rec-discard-title" onClick={(event) => event.stopPropagation()}>
      <div className="confirm-title" id="rec-discard-title">取消录音？</div>
      <p className="confirm-text">这段录音（{cancelTime}）会被丢弃，不保存。</p>
      <div className="modal-actions">
        <button className="btn-ghost" type="button" autoFocus onClick={() => setCancelTime(null)}>取消</button>
        <button className="btn-danger" type="button" onClick={() => { setCancelTime(null); onEnd(true); }}>丢弃</button>
      </div>
    </div>
  </div>;
  const status = <div className="rec-status" role="status"><i />{paused ? "已暂停" : "录音中"}</div>;
  if (compact) return <div className={`rec-compact${paused ? " paused" : ""}`}>{status}<strong>{time}</strong>{actions}{confirmation}</div>;
  const label = (device: Device) => device.virtual ? `${device.label}（虚拟）` : device.label;
  const selectedDevice = devices.find((device) => device.id === mic) ?? devices[0];
  return <section className={`rec-hero${paused ? " paused" : " recording"}`} aria-label="录音演示面板">
    {status}
    <div className="rec-timer">{time}</div>
    <div className="rec-bars" aria-hidden="true">
      {wave.map((height, i) => <i key={i} style={{ height, animationDelay: `${-(i % 9) * 70}ms` }} />)}
    </div>
    <button className="rec-mic-pick" type="button" onClick={() => setChoosingMic(!choosingMic)} aria-expanded={choosingMic}>
      {icon}<span>麦克风</span><strong>{label(selectedDevice)}</strong><span aria-hidden="true">⌄</span>
    </button>
    {choosingMic && <div className="rec-mic-menu">
      {devices.map((device) => (
        <button type="button" key={device.id} aria-pressed={device.id === mic} onClick={() => {
          onMic(device.id);
          setChoosingMic(false);
        }}>{label(device)}{device.id === mic && <span aria-hidden="true">✓</span>}</button>
      ))}
    </div>}
    {actions}
    {confirmation}
  </section>;
}
