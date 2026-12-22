import { useEffect, useState, type FormEvent } from "react";
import { cloudMobile, registerMobile, resetMobilePassword, sendMobileEmailCode, signInMobile } from "./mobileLibrary";

type Mode = "login" | "register" | "reset";

// One account form for the Windows dialog and the mobile web page: login,
// email-code registration and password reset all happen in place.
export function MobileAuthForm({ variant, submitLabel, onAuthenticated }: {
  variant: "desktop" | "mobile";
  submitLabel: string;
  onAuthenticated: (code: string) => Promise<void>;
}) {
  const [mode, setMode] = useState<Mode>("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [verificationId, setVerificationId] = useState("");
  const [countdown, setCountdown] = useState(0);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const needsCode = cloudMobile && mode !== "login";
  const prefix = variant === "desktop" ? "mobile-desktop" : "mobile";
  const inputClass = variant === "desktop" ? "boot-input" : undefined;
  const primaryClass = variant === "desktop" ? "btn-primary" : "mobile-primary";
  const ghostClass = variant === "desktop" ? "btn-ghost" : "mobile-ghost";

  useEffect(() => {
    if (!countdown) return;
    const timer = setTimeout(() => setCountdown(countdown - 1), 1000);
    return () => clearTimeout(timer);
  }, [countdown]);

  const switchMode = (next: Mode) => {
    setMode(next);
    setError("");
    setNotice("");
    setCode("");
    setVerificationId("");
  };

  const sendCode = async () => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await sendMobileEmailCode(email);
      if (mode === "register" && result.isUser) {
        setError("该邮箱已注册，请直接登录");
        return;
      }
      if (mode === "reset" && !result.isUser) {
        setError("该邮箱尚未注册，请先注册");
        return;
      }
      setVerificationId(result.verificationId);
      setCountdown(60);
      setNotice("验证码已发送到邮箱，请查收（包括垃圾邮件）");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "验证码发送失败，请重试");
    } finally { setBusy(false); }
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      if (!cloudMobile || mode === "login") {
        await onAuthenticated(await signInMobile(email, password));
      } else if (mode === "register") {
        await onAuthenticated(await registerMobile(email, password, verificationId, code));
      } else {
        await onAuthenticated(await resetMobilePassword(email, password, verificationId, code));
      }
      setPassword("");
      setCode("");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "操作失败，请重试");
    } finally { setBusy(false); }
  };

  return <form onSubmit={submit}>
    <label htmlFor={`${prefix}-code`}>{cloudMobile ? "闪念账号邮箱" : "测试访问码"}</label>
    <input id={`${prefix}-code`} className={inputClass} autoComplete={cloudMobile ? "username" : "off"}
      type={cloudMobile ? "email" : "password"} required value={email}
      onChange={(event) => setEmail(event.target.value)} />
    {cloudMobile && <>
      <label htmlFor={`${prefix}-password`}>{mode === "login" ? "闪念账号密码" : mode === "register" ? "设置密码（8–32 位，含字母和数字）" : "新密码（8–32 位，含字母和数字）"}</label>
      <input id={`${prefix}-password`} className={inputClass}
        autoComplete={mode === "login" ? "current-password" : "new-password"} type="password" required
        minLength={mode === "login" ? undefined : 8} maxLength={mode === "login" ? undefined : 32}
        pattern={mode === "login" ? undefined : "(?=.*[A-Za-z])(?=.*\\d).{8,32}"}
        title="密码需为 8–32 位，并同时包含字母和数字"
        value={password} onChange={(event) => setPassword(event.target.value)} />
    </>}
    {needsCode && <>
      <label htmlFor={`${prefix}-verify`}>邮箱验证码</label>
      <div style={{ display: "flex", gap: 8 }}>
        <input id={`${prefix}-verify`} className={inputClass} inputMode="numeric" autoComplete="one-time-code"
          required value={code} onChange={(event) => setCode(event.target.value)}
          style={{ flex: 1, minWidth: 0 }} />
        <button type="button" className={ghostClass} disabled={busy || countdown > 0 || !email}
          onClick={() => void sendCode()}>
          {countdown > 0 ? `${countdown} 秒后重发` : "发送验证码"}
        </button>
      </div>
    </>}
    {notice && <p role="status">{notice}</p>}
    {error && <p className={variant === "desktop" ? "recording-error" : undefined} role="alert">{error}</p>}
    <button className={primaryClass} disabled={busy || (needsCode && !verificationId)}>
      {busy ? "正在处理…" : mode === "register" ? "注册并连接" : mode === "reset" ? "重置密码并连接" : submitLabel}
    </button>
    {cloudMobile && mode === "login" && <>
      <button type="button" className={ghostClass} disabled={busy} onClick={() => switchMode("register")}>
        没有账号，去注册
      </button>
      <button type="button" className={ghostClass} disabled={busy} onClick={() => switchMode("reset")}>
        忘记密码
      </button>
    </>}
    {cloudMobile && mode !== "login" &&
      <button type="button" className={ghostClass} disabled={busy} onClick={() => switchMode("login")}>
        已有账号，去登录
      </button>}
  </form>;
}
