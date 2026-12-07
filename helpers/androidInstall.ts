import { isNativeApp } from "./nativeApp";

/** Short link that downloads the newest Android app (see "redirects" in vercel.json). */
export const APK_LINK = "/app.apk";

const DISMISSED_KEY = "classpresenter.installPromptDismissedAt";
const HIDE_FOR_MS = 7 * 24 * 60 * 60 * 1000;

/** True for someone on an Android phone using a browser (not our app, not an installed web app). */
export function isAndroidBrowser(): boolean {
  if (typeof navigator === "undefined" || isNativeApp()) return false;
  if (!/Android/i.test(navigator.userAgent)) return false;
  try {
    if (window.matchMedia("(display-mode: standalone)").matches) return false;
  } catch {
    // Ignore: treat as a normal browser tab.
  }
  return true;
}

export function installPromptRecentlyDismissed(): boolean {
  try {
    const at = Number(window.localStorage.getItem(DISMISSED_KEY));
    return Number.isFinite(at) && at > 0 && Date.now() - at < HIDE_FOR_MS;
  } catch {
    return false;
  }
}

export function rememberInstallPromptDismissed(): void {
  try {
    window.localStorage.setItem(DISMISSED_KEY, String(Date.now()));
  } catch {
    // Not remembered: it will show again next visit.
  }
}
