import { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { App } from "@capacitor/app";
import { isNativeApp } from "../helpers/nativeApp";

// The page a "back" press on Android should treat as the top of the app.
const ROOT_PATHS = ["/", "/dashboard", "/login"];

/**
 * Makes the Android back button behave like a phone app. A screen can claim the
 * press by listening for "cp:back" and calling preventDefault (the present
 * screen does this). Otherwise it goes back a page, and leaves the app from a
 * top-level page.
 */
export const NativeBackHandler = () => {
  const navigate = useNavigate();

  useEffect(() => {
    if (!isNativeApp()) return;
    let remove: (() => void) | undefined;
    let cancelled = false;

    App.addListener("backButton", () => {
      const event = new CustomEvent("cp:back", { cancelable: true });
      const notClaimed = window.dispatchEvent(event);
      if (!notClaimed) return;
      if (ROOT_PATHS.includes(window.location.pathname)) void App.exitApp();
      else navigate(-1);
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
  }, [navigate]);

  return null;
};
