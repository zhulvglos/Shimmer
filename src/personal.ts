// 个人功能开关：默认关闭，口令校验通过后显示热点榜与社交平台榜入口。
// 代码里只存口令的 SHA-256 校验哈希，不存口令明文。
const PASS_HASH = "6df682ead3f48232dbe9fa5d056cac1f64da7d02fce07875a7bc955b7423885b";
const UNLOCK_KEY = "shimmer.personal-unlocked";
const CATEGORIES_KEY = "shimmer.news-categories";

export const personalUnlocked = () => localStorage.getItem(UNLOCK_KEY) === "1";

export async function tryUnlock(passphrase: string): Promise<boolean> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(passphrase.trim()));
  const hex = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
  if (hex !== PASS_HASH) return false;
  localStorage.setItem(UNLOCK_KEY, "1");
  return true;
}

export const lockPersonal = () => localStorage.removeItem(UNLOCK_KEY);

export function savedCategories(all: string[]): string[] {
  try {
    const saved = JSON.parse(localStorage.getItem(CATEGORIES_KEY) ?? "null") as string[] | null;
    const valid = saved?.filter((id) => all.includes(id));
    return valid?.length ? valid : all;
  } catch { return all; }
}

export const saveCategories = (ids: string[]) =>
  localStorage.setItem(CATEGORIES_KEY, JSON.stringify(ids));
