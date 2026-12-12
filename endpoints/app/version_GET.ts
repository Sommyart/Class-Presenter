// Tells the Android app which build is the newest, so it can offer an update.
// Public on purpose (the app checks before and after sign-in). It reads
// app-version.json on the site itself, which the Android build workflow
// writes next to the APK (public/ClassPresenter.apk, served at /app.apk).
import superjson from "superjson";
import type { OutputType } from "./version_GET.schema";

const SITE = "https://presenter.sommyartimagery.online";

export async function handle(_request: Request) {
  const empty: OutputType = { versionCode: null, versionName: null, apkUrl: null };
  try {
    const response = await fetch(`${SITE}/app-version.json`, { cache: "no-store" });
    let result = empty;
    if (response.ok) {
      const info = (await response.json()) as { versionCode?: number };
      const code = Number(info.versionCode);
      if (Number.isFinite(code) && code > 0) {
        result = { versionCode: code, versionName: `1.0.${code}`, apkUrl: `${SITE}/app.apk` };
      }
    }
    return new Response(superjson.stringify(result), {
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "public, max-age=60, s-maxage=300",
      },
    });
  } catch {
    return new Response(superjson.stringify(empty), {
      headers: { "Content-Type": "application/json" },
    });
  }
}
