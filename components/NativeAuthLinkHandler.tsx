import { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { App } from "@capacitor/app";
import { toast } from "sonner";
import { isNativeApp } from "../helpers/nativeApp";
import { handleAuthDeepLink } from "../helpers/nativeGoogleSignIn";
import { useAuth } from "../helpers/useAuth";

/**
 * Finishes Google sign-in in the Android app: when the in-app browser tab sends
 * the person back with the one-time token, this signs them in and opens the dashboard.
 */
export const NativeAuthLinkHandler = () => {
  const navigate = useNavigate();
  const { onLogin } = useAuth();

  useEffect(() => {
    if (!isNativeApp()) return;
    let remove: (() => void) | undefined;
    let cancelled = false;

    App.addListener("appUrlOpen", async ({ url }) => {
      const result = await handleAuthDeepLink(url);
      if (result.kind === "signedIn") {
        onLogin(result.user);
        navigate("/dashboard", { replace: true });
      } else if (result.kind === "error") {
        toast.error(result.message);
      }
    })
      .then((handle) => {
        if (cancelled) void handle.remove();
        else remove = () => void handle.remove();
      })
      .catch(() => undefined);

    return () => {
      cancelled = true;
      remove?.();
    };
  }, [navigate, onLogin]);

  return null;
};
