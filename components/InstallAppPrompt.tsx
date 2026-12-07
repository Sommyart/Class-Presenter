import React, { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { Download, X } from "lucide-react";
import {
  APK_LINK,
  installPromptRecentlyDismissed,
  isAndroidBrowser,
  rememberInstallPromptDismissed,
} from "../helpers/androidInstall";
import styles from "./InstallAppPrompt.module.css";

// Pages where a banner would get in the way (presenting) or is pointless.
const HIDDEN_ON = [/^\/present\//, /^\/get-app/, /^\/signin-complete/];
// Pages with the bottom navigation bar: lift the banner above it.
const HAS_BOTTOM_NAV = /^\/(dashboard|presentations|settings|more)/;

/**
 * Tells people on an Android phone's browser that there is an Android app, with a
 * button that downloads it. Android asks them to confirm the install themselves.
 */
export const InstallAppPrompt = () => {
  const { pathname } = useLocation();
  const [visible, setVisible] = useState(false);
  const [started, setStarted] = useState(false);

  useEffect(() => {
    if (!isAndroidBrowser() || installPromptRecentlyDismissed()) return;
    // Wait for the opening splash to finish so the two do not overlap.
    const timer = window.setTimeout(() => setVisible(true), 2500);
    return () => window.clearTimeout(timer);
  }, []);

  if (!visible || HIDDEN_ON.some((pattern) => pattern.test(pathname))) return null;

  const dismiss = () => {
    rememberInstallPromptDismissed();
    setVisible(false);
  };

  return (
    <div
      className={`${styles.sheet} ${HAS_BOTTOM_NAV.test(pathname) ? styles.aboveNav : ""}`}
      role="dialog"
      aria-label="Get the ClassPresenter Android app"
    >
      <img className={styles.icon} src="/icons/icon-192.png" alt="" width={44} height={44} />
      <div className={styles.text}>
        <strong>Get the ClassPresenter app</strong>
        <span>
          {started
            ? "Download started. Open the file from your notifications, then tap Install."
            : "Full screen presenting and Do Not Disturb."}
        </span>
      </div>
      <a className={styles.install} href={APK_LINK} onClick={() => setStarted(true)}>
        <Download size={16} />
        {started ? "Again" : "Install"}
      </a>
      <button type="button" className={styles.close} onClick={dismiss} aria-label="Not now">
        <X size={16} />
      </button>
    </div>
  );
};
