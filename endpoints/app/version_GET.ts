// Tells the Android app which build is the newest, so it can offer an update.
// Public on purpose (the app checks before and after sign-in). It reads the
// "android-latest" release on GitHub, where each build records its number.
import superjson from "superjson";
import type { OutputType } from "./version_GET.schema";

const RELEASE_API = "https://api.github.com/repos/Sommyart/Class-Presenter/releases/tags/android-latest";

type GithubRelease = {
  body?: string | null;
  assets?: { name: string; browser_download_url: string }[];
};

export async function handle(_request: Request) {
  const empty: OutputType = { versionCode: null, versionName: null, apkUrl: null };
  try {
    const response = await fetch(RELEASE_API, {
      headers: { Accept: "application/vnd.github+json", "User-Agent": "ClassPresenter" },
    });
    let result = empty;
    if (response.ok) {
      const release = (await response.json()) as GithubRelease;
      const asset = release.assets?.find((a) => a.name === "ClassPresenter.apk");
      const match = /versionCode:\s*(\d+)/.exec(release.body ?? "");
      if (asset && match) {
        const code = Number.parseInt(match[1], 10);
        result = { versionCode: code, versionName: `1.0.${code}`, apkUrl: asset.browser_download_url };
      }
    }
    return new Response(superjson.stringify(result), {
      headers: {
        "Content-Type": "application/json",
        // A few minutes is plenty, and keeps GitHub's request limit safe.
        "Cache-Control": "public, max-age=60, s-maxage=300",
      },
    });
  } catch {
    return new Response(superjson.stringify(empty), {
      headers: { "Content-Type": "application/json" },
    });
  }
}
