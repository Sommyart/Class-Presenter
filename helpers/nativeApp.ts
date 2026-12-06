// Bridges the web app to the Android shell (Capacitor) when it is running inside
// it, and falls back to browser features on a phone's browser. Everything here
// is safe to call anywhere: failures are swallowed, because none of it is
// essential to presenting.
import { Capacitor } from "@capacitor/core";
import { ScreenOrientation } from "@capacitor/screen-orientation";
import { StatusBar } from "@capacitor/status-bar";
import { KeepAwake } from "@capacitor-community/keep-awake";
import { disableDnd, enableDnd } from "./doNotDisturb";

export function isNativeApp(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

/** True on phones and tablets, where taps and swipes are the way to move around. */
export function isTouchDevice(): boolean {
  try {
    return window.matchMedia("(pointer: coarse)").matches;
  } catch {
    return false;
  }
}

type WakeLockSentinelLike = { release: () => Promise<void> };
let webWakeLock: WakeLockSentinelLike | null = null;

/**
 * Landscape, full screen, screen kept on. Called when a presentation starts.
 * `root` is the element to take full screen in a browser (a browser only allows
 * landscape locking while in full screen).
 */
export async function enterPresentMode(root: HTMLElement | null): Promise<void> {
  if (isNativeApp()) {
    await ScreenOrientation.lock({ orientation: "landscape" }).catch(() => undefined);
    await StatusBar.hide().catch(() => undefined);
    await KeepAwake.keepAwake().catch(() => undefined);
    // Calls and notifications stay quiet while presenting (alarms still ring).
    await enableDnd();
    return;
  }
  if (!isTouchDevice()) return;
  try {
    if (root && !document.fullscreenElement) await root.requestFullscreen();
    await (screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> }).lock?.("landscape");
  } catch {
    // Not allowed here (no tap just before, or an unsupported browser).
  }
  try {
    const wakeLock = (navigator as Navigator & { wakeLock?: { request: (t: "screen") => Promise<WakeLockSentinelLike> } }).wakeLock;
    webWakeLock = (await wakeLock?.request("screen")) ?? null;
  } catch {
    webWakeLock = null;
  }
}

/** Puts the phone back the way it was: any orientation, status bar, normal sleep. */
export async function leavePresentMode(): Promise<void> {
  if (isNativeApp()) {
    await ScreenOrientation.unlock().catch(() => undefined);
    await StatusBar.show().catch(() => undefined);
    await KeepAwake.allowSleep().catch(() => undefined);
    await disableDnd();
    return;
  }
  try {
    screen.orientation?.unlock?.();
  } catch {
    // Nothing to undo.
  }
  try {
    await webWakeLock?.release();
  } catch {
    // Already released.
  }
  webWakeLock = null;
}
