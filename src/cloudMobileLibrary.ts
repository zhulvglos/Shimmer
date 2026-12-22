import cloudbase from "@cloudbase/js-sdk";
import { invoke, isTauri } from "@tauri-apps/api/core";

const env = import.meta.env.VITE_SHIMMER_CLOUDBASE_ENV?.trim() || "shimmer-sync-test-d9dcpb8d04aab9";

// Windows app (formal and sync-test editions): the webview origin (tauri.localhost) is
// not a CloudBase web security domain, and adding it would require leaving
// the free trial plan. Route the SDK's auth and cloud-function requests
// through the Tauri native HTTPS command instead, which allowlists the test
// gateway. The iPhone/desktop web pages keep the SDK's default web adapter,
// so the already-verified browser sync is untouched.
const useNativeTransport = isTauri();

const ALLOWED_HEADERS = new Set([
  "accept",
  "accept-language",
  "authorization",
  "content-type",
  "x-device-id",
  "x-request-id",
  "x-sdk-version",
  "x-seqid",
  "x-tcb-region",
  "x-tcb-trace",
]);

type SdkRequestOptions = {
  url: string;
  method?: string;
  headers?: Record<string, unknown>;
  data?: unknown;
  body?: unknown;
  timeout?: number;
  signal?: AbortSignal;
  shouldThrowOnError?: boolean;
};

type NativeResponse = {
  statusCode: number;
  headers: { name: string; value: string }[];
  body: string;
};

function parseBody(body: string): unknown {
  const trimmed = body.trim();
  if (!trimmed) return "";
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    try {
      return JSON.parse(trimmed);
    } catch {
      return body;
    }
  }
  return body;
}

class NativeCloudBaseRequest {
  private timeout: number;

  constructor(config?: { timeout?: number }) {
    this.timeout = config?.timeout ?? 8000;
  }

  private async send(options: SdkRequestOptions) {
    if (options.signal?.aborted) throw new Error("同步请求已取消");
    const method = (options.method ?? "GET").toUpperCase();
    let url = options.url.startsWith("//") ? `https:${options.url}` : options.url;

    const headers = Object.entries(options.headers ?? {})
      .filter(
        ([name, value]) =>
          ALLOWED_HEADERS.has(name.toLowerCase()) &&
          (typeof value === "string" || typeof value === "number"),
      )
      .map(([name, value]) => ({ name, value: String(value) }));
    const contentType = headers
      .find((header) => header.name.toLowerCase() === "content-type")
      ?.value.toLowerCase();

    let body: string | undefined;
    if (method === "GET" || method === "HEAD") {
      if (options.data && typeof options.data === "object") {
        const parsed = new URL(url);
        for (const [key, value] of Object.entries(options.data as Record<string, unknown>)) {
          if (value !== undefined && value !== null) parsed.searchParams.set(key, String(value));
        }
        url = parsed.href;
      }
    } else if (typeof options.body === "string") {
      body = options.body;
    } else if (options.body !== undefined && options.body !== null) {
      body = JSON.stringify(options.body);
    } else if (typeof options.data === "string") {
      body = options.data;
    } else if (options.data !== undefined && options.data !== null) {
      body = contentType?.includes("application/x-www-form-urlencoded")
        ? new URLSearchParams(
            Object.entries(options.data as Record<string, unknown>).map(([key, value]) => [
              key,
              String(value),
            ]),
          ).toString()
        : JSON.stringify(options.data);
    }

    const response = await invoke<NativeResponse>("cloudbase_native_request", {
      request: {
        method,
        url,
        headers,
        body: body ?? null,
        timeoutMs: options.timeout ?? this.timeout,
      },
    });
    if (options.signal?.aborted) throw new Error("同步请求已取消");
    return {
      data: parseBody(response.body),
      statusCode: response.statusCode,
      header: Object.fromEntries(
        response.headers.map((header) => [header.name.toLowerCase(), header.value]),
      ),
    };
  }

  get(options: SdkRequestOptions) {
    return this.send({ ...options, method: "GET" });
  }

  post(options: SdkRequestOptions) {
    return this.send({ ...options, method: "POST" });
  }

  put(options: SdkRequestOptions) {
    return this.send({ ...options, method: "PUT" });
  }

  patch(options: SdkRequestOptions) {
    return this.send({ ...options, method: "PATCH" });
  }

  delete(options: SdkRequestOptions) {
    return this.send({ ...options, method: "DELETE" });
  }

  async fetch(options: SdkRequestOptions) {
    const result = await this.send(options);
    // Mirror the SDK web adapter: HTTP errors reject unless the caller
    // (the cloud-function gateway) asked to inspect the status itself.
    if (
      options.shouldThrowOnError !== false &&
      (result.statusCode < 200 || result.statusCode >= 300)
    ) {
      throw result.data && typeof result.data === "object"
        ? result.data
        : new Error(`同步服务返回 ${result.statusCode}`);
    }
    return result;
  }

  upload(): Promise<never> {
    return Promise.reject(new Error("同步测试版不支持文件上传"));
  }

  download(): Promise<never> {
    return Promise.reject(new Error("同步测试版不支持文件下载"));
  }
}

if (useNativeTransport) {
  cloudbase.useAdapters({
    runtime: "tauri-windows",
    isMatch: () => true,
    genAdapter: () => ({
      root: window,
      wsClass: WebSocket,
      reqClass: NativeCloudBaseRequest,
      localStorage: window.localStorage,
    }),
  } as Parameters<typeof cloudbase.useAdapters>[0]);
}

const app = cloudbase.init({ env, region: "ap-shanghai", timeout: 8000 });
const auth = app.auth({ persistence: "local" });

export async function signInCloudMobile(email: string, password: string) {
  const { data, error } = await auth.signInWithPassword({ email, password });
  if (error || !data?.session) throw new Error("闪念账号登录失败，请核对账号和密码");
}

type AuthError = { message?: string; code?: string };
type Verification = { verification_id?: string; is_user?: boolean };
const authApi = auth as unknown as {
  getVerification: (input: { email: string }) => Promise<Verification & { error?: AuthError }>;
  verify: (input: { verification_id: string; verification_code: string }) =>
    Promise<{ verification_token?: string; error?: AuthError }>;
  signUp: (input: { email: string; password: string; verification_code: string; verification_token: string }) =>
    Promise<{ data?: { session?: unknown }; error?: AuthError }>;
  signIn: (input: { username: string; verification_token: string }) =>
    Promise<{ data?: { session?: unknown }; error?: AuthError }>;
  updateUser: (input: { password: string }) => Promise<{ error?: AuthError }>;
};

function authMessage(error?: AuthError, fallback = "操作失败，请重试") {
  const text = `${error?.code ?? ""} ${error?.message ?? ""}`.toLowerCase();
  if (text.includes("already") || text.includes("exist")) return "该邮箱已注册，请直接登录";
  if (text.includes("expired")) return "验证码已过期，请重新发送";
  if (text.includes("verification") || text.includes("code")) return "验证码不正确，请核对后重试";
  if (text.includes("password")) return "密码需为 8–32 位，并同时包含字母和数字";
  if (text.includes("captcha")) return "需要完成安全验证，请稍后再试";
  if (text.includes("rate") || text.includes("limit") || text.includes("frequent")) return "发送太频繁，请稍后再试";
  return fallback;
}

export async function sendEmailCode(email: string) {
  const result = await authApi.getVerification({ email });
  if (result.error || !result.verification_id) {
    throw new Error(authMessage(result.error, "验证码发送失败，请核对邮箱后重试"));
  }
  return { verificationId: result.verification_id, isUser: Boolean(result.is_user) };
}

async function verifyEmailCode(verificationId: string, code: string) {
  const result = await authApi.verify({ verification_id: verificationId, verification_code: code.trim() });
  if (result.error || !result.verification_token) {
    throw new Error(authMessage(result.error, "验证码不正确，请核对后重试"));
  }
  return result.verification_token;
}

export async function registerCloudMobile(email: string, password: string, verificationId: string, code: string) {
  const token = await verifyEmailCode(verificationId, code);
  const { data, error } = await authApi.signUp({
    email, password, verification_code: code.trim(), verification_token: token,
  });
  if (error) throw new Error(authMessage(error, "注册失败，请重试"));
  if (!data?.session) await signInCloudMobile(email, password);
}

export async function resetCloudMobilePassword(email: string, password: string, verificationId: string, code: string) {
  const token = await verifyEmailCode(verificationId, code);
  const signed = await authApi.signIn({ username: email, verification_token: token });
  if (signed.error || !signed.data?.session) {
    throw new Error(authMessage(signed.error, "该邮箱尚未注册，请先注册"));
  }
  const updated = await authApi.updateUser({ password });
  if (updated.error) throw new Error(authMessage(updated.error, "密码重置失败，请重试"));
}

export async function signOutCloudMobile() {
  await auth.signOut();
}

export async function callCloudMobile(changes: unknown): Promise<unknown> {
  const { result } = await app.callFunction({
    name: "shimmer-mobile-library",
    data: changes ? { operation: "write", changes } : { operation: "read" },
    parse: true,
  });
  return typeof result === "string" ? JSON.parse(result) : result;
}
