// Google sign-in for the Android app. Google does not allow sign-in inside an
// app's own web view, so it opens in an in-app browser tab (Chrome Custom Tab).
// When it finishes, that tab shows a "Return to ClassPresenter" button that opens
// online.sommyartimagery.classpresenter://auth?token=..., which brings the app
// back. The app then trades the one-time token for a session, using a secret
// (the "verifier") that never left the app, so no other app can use the token.
import { Browser } from "@capacitor/browser";
import { postEstablishSession } from "../endpoints/auth/establish_session_POST.schema";
import type { User } from "./User";

const VERIFIER_KEY = "classpresenter.googleVerifier";
const DEEP_LINK_PREFIX = "online.sommyartimagery.classpresenter://auth";

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return toHex(new Uint8Array(digest));
}

/** Opens Google sign-in in an in-app browser tab. */
export async function startNativeGoogleSignIn(provider: string): Promise<void> {
  const verifier = toHex(crypto.getRandomValues(new Uint8Array(32)));
  const challenge = await sha256Hex(verifier);
  try {
    localStorage.setItem(VERIFIER_KEY, verifier);
  } catch {
    throw new Error("This device blocked saving sign-in data. Please try again.");
  }
  const url =
    `${window.location.origin}/_api/auth/oauth_authorize` +
    `?provider=${encodeURIComponent(provider)}&app=1&challenge=${challenge}`;
  await Browser.open({ url });
}

/** Lets the sign-in button know when the person closes the browser tab. */
export async function onNativeBrowserClosed(callback: () => void): Promise<() => void> {
  const handle = await Browser.addListener("browserFinished", callback);
  return () => void handle.remove();
}

export type DeepLinkResult =
  | { kind: "ignored" }
  | { kind: "signedIn"; user: User }
  | { kind: "error"; message: string };

/** Handles online.sommyartimagery.classpresenter://auth?... coming back into the app. */
export async function handleAuthDeepLink(link: string): Promise<DeepLinkResult> {
  if (!link.startsWith(DEEP_LINK_PREFIX)) return { kind: "ignored" };

  let params: URLSearchParams;
  try {
    params = new URL(link).searchParams;
  } catch {
    return { kind: "ignored" };
  }

  // The in-app browser tab is no longer needed. Android cannot close it from here,
  // but coming back to the app puts it in front.
  await Browser.close().catch(() => undefined);

  const error = params.get("error");
  if (error) return { kind: "error", message: error };

  const token = params.get("token");
  let verifier: string | null = null;
  try {
    verifier = localStorage.getItem(VERIFIER_KEY);
  } catch {
    verifier = null;
  }
  if (!token || !verifier) {
    return { kind: "error", message: "Sign-in could not be completed. Please try again." };
  }

  try {
    const result = await postEstablishSession({ tempToken: token, verifier });
    if ("error" in result) {
      return { kind: "error", message: "Sign-in could not be completed. Please try again." };
    }
    try {
      localStorage.removeItem(VERIFIER_KEY);
    } catch {
      // Not important: the secret is useless once the token is used.
    }
    return { kind: "signedIn", user: result.user as User };
  } catch {
    return { kind: "error", message: "Sign-in could not be completed. Check your connection and try again." };
  }
}
