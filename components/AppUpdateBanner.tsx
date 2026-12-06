import React, { useEffect, useState } from "react";
import { Download, X } from "lucide-react";
import { checkForAppUpdate, type AppUpdate } from "../helpers/appUpdate";
import { Button } from "./Button";
import styles from "./AppUpdateBanner.module.css";

const DISMISSED_KEY = "classpresenter.dismissedUpdate";

// Shown at the top of the Android app when a newer app build is available.
export const AppUpdateBanner = () => {
  const [update, setUpdate] = useState<AppUpdate | null>(null);

  useEffect(() => {
    let cancelled = false;
    void checkForAppUpdate().then((found) => {
      if (cancelled || !found) return;
      try {
        if (window.localStorage.getItem(DISMISSED_KEY) === String(found.versionCode)) return;
      } catch {
        // Storage unavailable: show the banner anyway.
      }
      setUpdate(found);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!update) return null;

  const dismiss = () => {
    try {
      window.localStorage.setItem(DISMISSED_KEY, String(update.versionCode));
    } catch {
      // Not remembered: it will come back next time.
    }
    setUpdate(null);
  };

  // The phone's browser handles the download; open the file when it finishes.
  const download = () => {
    window.location.href = update.apkUrl;
  };

  return (
    <div className={styles.banner} role="status">
      <Download className={styles.icon} />
      <div className={styles.text}>
        <strong>New version {update.versionName} is ready</strong>
        <span>Tap Update, then open the downloaded file to install it.</span>
      </div>
      <Button size="sm" variant="primary" onClick={download}>
        Update
      </Button>
      <button type="button" className={styles.close} onClick={dismiss} aria-label="Not now">
        <X size={16} />
      </button>
    </div>
  );
};
