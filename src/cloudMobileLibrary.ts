import cloudbase from "@cloudbase/js-sdk";

const env = import.meta.env.VITE_SHIMMER_CLOUDBASE_ENV?.trim();
const app = cloudbase.init({ env, region: "ap-shanghai", timeout: 8000 });
const auth = app.auth({ persistence: "local" });

export async function signInCloudMobile(email: string, password: string) {
  const { data, error } = await auth.signInWithPassword({ email, password });
  if (error || !data?.session) throw new Error("闪念账号登录失败，请核对账号和密码");
}

export async function hasCloudMobileSession() {
  return !!await auth.getLoginState();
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
