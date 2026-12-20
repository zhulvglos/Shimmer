import { useRef, useState, type FormEvent } from "react";
import { flushFolderData, getFolderData, updateFolderData } from "./folderData";
import { mobileEntries, cloudMobile, mobilePage, mobileEnabled, signInMobile, signOutMobile, restoreLocalImages, syncMobileLibrary } from "./mobileLibrary";
import { syncCards } from "./nutstoreSync";
import { useMobileLibrarySync } from "./useMobileLibrarySync";

export type MobileSyncCounts = { memos: number; notes: number; trash: number };

function countsOf(cards: { kind: string; deletedAt?: number }[]): MobileSyncCounts {
  return {
    memos: cards.filter((card) => card.kind === "memos" && !card.deletedAt).length,
    notes: cards.filter((card) => card.kind === "notes" && !card.deletedAt).length,
    trash: cards.filter((card) => card.deletedAt).length,
  };
}

// Dual-channel manual sync: Nutstore (PC-to-PC, incl. recordings/images) and
// CloudBase mobile sync (phone text) run independently against the same
// local cards. Each channel keeps its own base fingerprints, so one tap can
// reconcile both in sequence without either channel overwriting the other.
export function useDesktopMobileSync(key: string, scope: string | undefined, canSync: () => boolean) {
  const storageKey = `shimmer.mobile-test:${scope}`;
  const binding = scope ? getFolderData(key)?.mobileLibrary : undefined;
  const cloudSync = scope ? getFolderData(key)?.cloudSync : undefined;
  const [connection, setConnection] = useState<{ scope: string; code: string }>();
  const code = scope ? (connection?.scope === scope ? connection.code : localStorage.getItem(storageKey) ?? "") : "";
  const activeScope = useRef(scope);
  activeScope.current = scope;
  const { status, sync, busy: syncing } = useMobileLibrarySync(mobileEnabled && scope && code ? scope : undefined, async () => {
    if (!canSync()) return false;
    const read = () => {
      const data = getFolderData(key);
      if (activeScope.current !== scope || !data || data.mobileLibrary?.id !== binding?.id || !canSync()) {
        throw new Error("当前账户或编辑状态已变更");
      }
      return data;
    };
    await flushFolderData(key);
    await syncMobileLibrary(code, binding?.id, () => {
      const data = read();
      return { entries: mobileEntries(data.cards, data.deletedCardIds, data.cardDeletions), base: data.mobileLibrary?.base ?? {} };
    }, async ({ entries, sources }, nextBinding) => {
      const data = read();
      const cards = restoreLocalImages(syncCards(entries, data.cards), data.cards, sources);
      if (JSON.stringify(data.mobileLibrary) === JSON.stringify(nextBinding) &&
          JSON.stringify(data.cards) === JSON.stringify(cards)) return;
      updateFolderData(key, { cards, mobileLibrary: nextBinding });
      window.dispatchEvent(new CustomEvent("shimmer-cards-changed", { detail: key }));
      await flushFolderData(key);
    });
    return true;
  });

  const connect = async (nextCode: string) => {
    const data = getFolderData(key);
    if (!scope || !data) throw new Error("请先打开本地闪念账户");
    if (activeScope.current !== scope) throw new Error("本地账户已切换，请重新开启");
    localStorage.setItem(storageKey, nextCode);
    setConnection({ scope, code: nextCode });
  };

  const disconnect = async () => {
    try {
      await signOutMobile();
    } finally {
      // Always drop the local connection marker, even if the server-side
      // revoke fails (e.g. an already-expired session), so the user can
      // sign in again instead of being stuck on a dead session. The folder
      // binding is kept, so signing back into the same account resumes.
      if (scope) localStorage.removeItem(storageKey);
      if (scope) setConnection({ scope, code: "" });
    }
  };

  const cards = scope ? getFolderData(key)?.cards ?? [] : [];
  return {
    status, sync, syncing, connect, disconnect,
    connected: !!code, cloudSyncAccount: cloudSync?.account,
    hasBinding: !!binding, counts: countsOf(cards),
  };
}

export function DesktopMobileSync({ account, folderPath, state, onBackup, onSyncAll }: {
  account: string;
  folderPath: string | null;
  state: ReturnType<typeof useDesktopMobileSync>;
  onBackup: () => Promise<boolean>;
  onSyncAll: () => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [qr, setQr] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [backedUp, setBackedUp] = useState(false);

  const scopePreview = (counts: MobileSyncCounts) => <>
    <p>当前数据文件夹：{folderPath ?? "（未打开）"}<br />当前账号：「{account}」</p>
    <p>将同步便签 {counts.memos} 条、笔记 {counts.notes} 条、回收站 {counts.trash} 条（文字、清单和回收站状态；图片在手机上显示占位，电脑原图保留）。</p>
  </>;

  const backup = async () => {
    setBusy(true);
    setError("");
    try {
      if (await onBackup()) setBackedUp(true);
    } catch {
      setError("备份失败，请重试。");
    } finally { setBusy(false); }
  };

  const connect = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await state.connect(await signInMobile(code, password));
      setCode("");
      setPassword("");
    } catch (error) {
      setError(error instanceof Error ? error.message : "手机同步连接失败");
    } finally { setBusy(false); }
  };

  const disconnect = async () => {
    setBusy(true);
    setError("");
    try {
      await state.disconnect();
    } catch {
      setError("退出时连接同步服务失败，已在本机断开，可重新登录");
    } finally { setBusy(false); }
  };

  const toggle = () => {
    setOpen(!open);
    if (!qr) void import("qrcode").then(({ toDataURL }) => toDataURL(mobilePage(), { width: 150, margin: 1 }))
      .then(setQr).catch(() => {});
  };

  const loginFields = <>
    <label htmlFor="mobile-desktop-code">{cloudMobile ? "闪念账号邮箱" : "测试访问码"}</label>
    <input id="mobile-desktop-code" className="boot-input" autoComplete={cloudMobile ? "username" : "off"} type={cloudMobile ? "email" : "password"} required
      value={code} onChange={(event) => setCode(event.target.value)} />
    {cloudMobile && <>
      <label htmlFor="mobile-desktop-password">闪念账号密码</label>
      <input id="mobile-desktop-password" className="boot-input" autoComplete="current-password" type="password" required
        value={password} onChange={(event) => setPassword(event.target.value)} />
    </>}
  </>;

  return <div className="set-row-wrap">
    <button type="button" className="set-row" aria-expanded={open} onClick={toggle}>
      <span className="set-texts">
        <span className="set-title">手机同步</span>
        <span className="set-sub">{state.connected ? state.status : "在手机上查看和编辑便签笔记"}</span>
      </span>
    </button>
    {open && <div className="set-detail mobile-sync-settings">
      {state.connected ? <>
        {qr && <img src={qr} width={150} height={150} alt="打开手机网页版的二维码" />}
        <a href={mobilePage()} target="_blank" rel="noreferrer">打开手机网页版</a>
        <button type="button" className="btn-primary" disabled={busy || state.syncing} onClick={() => void onSyncAll()}>
          {state.syncing ? "正在同步…" : "同步"}
        </button>
        <p>{state.cloudSyncAccount
          ? "点「同步」会同时和坚果云、手机端对账。"
          : "点「同步」只和手机端对账；绑定坚果云后会一起同步。"}</p>
        <button type="button" className="btn-ghost" disabled={busy || state.syncing} onClick={() => void disconnect()}>
          {busy ? "正在退出…" : "退出同步账号"}
        </button>
        {error && <p className="recording-error" role="alert">{error}</p>}
      </> : <form onSubmit={connect}>
        <p>保存只写入本机，点「同步」后才与手机交换数据。{state.cloudSyncAccount ? "坚果云同步继续保留，两条通道点一次同步一起对账。" : ""}</p>
        {!state.hasBinding && <>
          {scopePreview(state.counts)}
          <button type="button" className="btn-ghost" disabled={busy} onClick={() => void backup()}>
            {backedUp ? "已备份完整数据" : "先备份完整数据"}
          </button>
          <label>
            <input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} />
            我已确认同步范围，重要数据已备份
          </label>
        </>}
        {loginFields}
        <button className="btn-primary" disabled={busy || (!state.hasBinding && !confirmed)}>
          {busy ? "正在连接…" : "连接同步账号"}
        </button>
        {error && <p className="recording-error" role="alert">{error}</p>}
      </form>}
    </div>}
  </div>;
}
