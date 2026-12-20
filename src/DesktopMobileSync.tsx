import { useRef, useState, type FormEvent } from "react";
import { invoke } from "@tauri-apps/api/core";
import { flushFolderData, getFolderData, updateFolderData } from "./folderData";
import { mobileEntries, cloudMobile, mobilePage, mobileEnabled, signInMobile, signOutMobile, restoreLocalImages, syncMobileLibrary } from "./mobileLibrary";
import { localEntries, mergeEntries, readSnapshot, syncCards, type SyncFile } from "./nutstoreSync";
import { useMobileLibrarySync } from "./useMobileLibrarySync";

export type MobileSyncCounts = { memos: number; notes: number; trash: number };

function countsOf(cards: { kind: string; deletedAt?: number }[]): MobileSyncCounts {
  return {
    memos: cards.filter((card) => card.kind === "memos" && !card.deletedAt).length,
    notes: cards.filter((card) => card.kind === "notes" && !card.deletedAt).length,
    trash: cards.filter((card) => card.deletedAt).length,
  };
}

export function useDesktopMobileSync(key: string, scope: string | undefined, canSync: () => boolean) {
  const storageKey = `shimmer.mobile-test:${scope}`;
  const binding = scope ? getFolderData(key)?.mobileLibrary : undefined;
  const cloudSync = scope ? getFolderData(key)?.cloudSync : undefined;
  const [connection, setConnection] = useState<{ scope: string; code: string }>();
  const code = scope ? (connection?.scope === scope ? connection.code : localStorage.getItem(storageKey) ?? "") : "";
  const activeScope = useRef(scope);
  activeScope.current = scope;
  const { status, sync, busy: syncing } = useMobileLibrarySync(mobileEnabled && scope && code ? scope : undefined, async () => {
    if (!canSync() || getFolderData(key)?.cloudSync) return false;
    const read = () => {
      const data = getFolderData(key);
      if (activeScope.current !== scope || !data || data.cloudSync || data.mobileLibrary?.id !== binding?.id || !canSync()) {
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
    if (!scope || !data || data.cloudSync) throw new Error("该数据文件夹已绑定坚果云，请先完成切换流程");
    if (activeScope.current !== scope) throw new Error("本地账户已切换，请重新开启");
    localStorage.setItem(storageKey, nextCode);
    setConnection({ scope, code: nextCode });
  };

  // Switch step 1: pull the latest Nutstore cards into this folder so the
  // migration preview (and the later mobile upload) covers them. Recordings
  // stay local / in Nutstore; only cards move to mobile sync.
  const pullNutstoreLatest = async (): Promise<MobileSyncCounts> => {
    const data = getFolderData(key);
    const binding = data?.cloudSync;
    if (!scope || !data || !binding) throw new Error("当前数据文件夹没有绑定坚果云");
    if (!canSync()) throw new Error("请先保存或关闭正在编辑的内容");
    await flushFolderData(key);
    const file = await invoke<SyncFile>("read_nutstore",
      { scope, account: binding.account, space: binding.space });
    const remote = readSnapshot(file);
    if (binding.remoteId && remote?.id !== binding.remoteId) {
      throw new Error("云端同步文件已丢失或被替换，已暂停切换。本地数据仍可使用。");
    }
    const start = getFolderData(key);
    if (!start || activeScope.current !== scope) throw new Error("本地账户已切换，请重新开始切换");
    const local = localEntries(start.cards, binding.base, start.deletedCardIds, start.cardDeletions);
    const merged = await mergeEntries(local, remote?.entries ?? {}, binding.base);
    const cards = syncCards(merged.entries, start.cards);
    updateFolderData(key, { cards });
    window.dispatchEvent(new CustomEvent("shimmer-cards-changed", { detail: key }));
    await flushFolderData(key);
    return countsOf(cards);
  };

  // Switch final step: the caller has already pulled, backed up, previewed
  // and signed in to the mobile account. Only then drop the Nutstore
  // binding; on failure restore it so the folder keeps its old sync.
  const completeSwitchFromNutstore = async (nextCode: string) => {
    const data = getFolderData(key);
    const previous = data?.cloudSync;
    if (!scope || !data || !previous) throw new Error("当前数据文件夹没有绑定坚果云");
    if (activeScope.current !== scope) throw new Error("本地账户已切换，请重新开始切换");
    try {
      updateFolderData(key, { cloudSync: undefined });
      await flushFolderData(key);
      await invoke("disconnect_nutstore", { scope });
    } catch (error) {
      updateFolderData(key, { cloudSync: previous });
      await flushFolderData(key).catch(() => {});
      throw error;
    }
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
    status, sync, syncing, connect, disconnect, pullNutstoreLatest, completeSwitchFromNutstore,
    connected: !!code, blocked: !!cloudSync, cloudSyncAccount: cloudSync?.account,
    hasBinding: !!binding, counts: countsOf(cards),
  };
}

export function DesktopMobileSync({ account, folderPath, state, onBackup }: {
  account: string;
  folderPath: string | null;
  state: ReturnType<typeof useDesktopMobileSync>;
  onBackup: () => Promise<boolean>;
}) {
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [qr, setQr] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [backedUp, setBackedUp] = useState(false);
  const [pulled, setPulled] = useState<MobileSyncCounts | null>(null);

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

  const pull = async () => {
    setBusy(true);
    setError("");
    try {
      setPulled(await state.pullNutstoreLatest());
    } catch (error) {
      setError(error instanceof Error ? error.message : "拉取坚果云最新数据失败");
    } finally { setBusy(false); }
  };

  const switchFromNutstore = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const nextCode = await signInMobile(code, password);
      await state.completeSwitchFromNutstore(nextCode);
      setCode("");
      setPassword("");
    } catch (error) {
      setError(error instanceof Error ? error.message : "切换失败，原坚果云绑定和本地数据已保留，可重试。");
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

  const confirmBlock = <>
    <button type="button" className="btn-ghost" disabled={busy} onClick={() => void backup()}>
      {backedUp ? "已备份完整数据" : "先备份完整数据"}
    </button>
    <label>
      <input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} />
      我已确认同步范围，重要数据已备份
    </label>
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
        <button type="button" className="btn-primary" disabled={busy || state.syncing || state.blocked} onClick={() => void state.sync()}>
          {state.syncing ? "正在同步…" : "同步"}
        </button>
        <button type="button" className="btn-ghost" disabled={busy || state.syncing} onClick={() => void disconnect()}>
          {busy ? "正在退出…" : "退出同步账号"}
        </button>
        {error && <p className="recording-error" role="alert">{error}</p>}
      </> : state.blocked ? <>
        <p>该数据文件夹已绑定坚果云{state.cloudSyncAccount ? `（${state.cloudSyncAccount}）` : ""}。同一数据文件夹只能用一种双向同步，切换到手机同步按下面顺序走，失败可重试，原数据和备份都会保留。</p>
        <p>第 1 步：拉取坚果云最新便签和笔记到本机。</p>
        <button type="button" className="btn-ghost" disabled={busy} onClick={() => void pull()}>
          {pulled ? "已拉取，可重新拉取" : "拉取坚果云最新数据"}
        </button>
        {pulled && <>
          <p>第 2 步：备份并确认迁移范围。</p>
          {scopePreview(pulled)}
          {confirmBlock}
          <p>第 3 步：登录手机同步账号并完成切换。切换后坚果云不再同步这个文件夹，云端原文件保留。</p>
          <form onSubmit={switchFromNutstore}>
            {loginFields}
            <button className="btn-primary" disabled={busy || !confirmed}>{busy ? "正在切换…" : "确认切换到手机同步"}</button>
          </form>
        </>}
        {error && <p className="recording-error" role="alert">{error}</p>}
      </> : <form onSubmit={connect}>
        <p>保存只写入本机，点「同步」后才与手机交换数据。</p>
        {!state.hasBinding && <>
          {scopePreview(state.counts)}
          {confirmBlock}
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
