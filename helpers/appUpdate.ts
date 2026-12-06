// Lets the Android app notice that a newer ClassPresenter.apk is available.
// Web changes reach the app by themselves; this is only for new app builds.
import { App } from "@capacitor/app";
import { isNativeApp } from "./nativeApp";
import { getAppVersion } from "../endpoints/app/version_GET.schema";

export type AppUpdate = { versionCode: number; versionName: string; apkUrl: string };

/** The newer build, or null when this one is current (or this is not the app). */
export async function checkForAppUpdate(): Promise<AppUpdate | null> {
  if (!isNativeApp()) return null;
  try {
    const [installedInfo, latest] = await Promise.all([App.getInfo(), getAppVersion()]);
    const installed = Number.parseInt(installedInfo.build, 10);
    if (!Number.isFinite(installed) || !latest.versionCode || !latest.apkUrl) return null;
    if (latest.versionCode <= installed) return null;
    return {
      versionCode: latest.versionCode,
      versionName: latest.versionName ?? `1.0.${latest.versionCode}`,
      apkUrl: latest.apkUrl,
    };
  } catch {
    return null;
  }
}
