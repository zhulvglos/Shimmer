import { useRef, useState } from "react";

export function useMobileLibrarySync(key: string | undefined, synchronize: () => Promise<boolean>) {
  const running = useRef(false);
  const [state, setState] = useState<{ key: string; busy: boolean; status: string }>();

  const sync = async () => {
    if (!key || running.current) return;
    running.current = true;
    setState({ key, busy: true, status: "正在同步…" });
    let status: string;
    try {
      status = await synchronize() ? "上次同步成功" : "请先保存或关闭正在编辑的内容";
    } catch {
      status = "同步失败，本地修改已保留。请检查网络或重新登录后再试。";
    } finally {
      running.current = false;
    }
    setState({ key, busy: false, status });
    return status;
  };

  const current = state?.key === key ? state : undefined;
  return { sync, busy: current?.busy ?? false, status: current?.status ?? "手动同步" };
}
