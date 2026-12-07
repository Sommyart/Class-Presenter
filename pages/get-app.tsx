import React from "react";
import { useEffect } from "react";
import { Link } from "react-router-dom";
import { Download } from "lucide-react";
import { APK_LINK } from "../helpers/androidInstall";
import styles from "./get-app.module.css";

// A page people can be sent to: what the Android app is and how to install it.
export default function GetAppPage() {
  useEffect(() => {
    document.title = "Get the ClassPresenter Android app";
  }, []);

  return (
    <div className={styles.page}>
      <main className={styles.card}>
        <img className={styles.icon} src="/icons/icon-192.png" alt="" width={72} height={72} />
        <h1>ClassPresenter for Android</h1>
        <p className={styles.lead}>Present full screen with a timer per slide, and Do Not Disturb keeps calls and notifications quiet while you present.</p>
        <a className={styles.button} href={APK_LINK}>
          <Download size={18} /> Download the app
        </a>
        <ol className={styles.steps}>
          <li>Tap <strong>Download the app</strong>. If Chrome warns about the file, choose to keep it.</li>
          <li>Open the file from your notifications or your Downloads.</li>
          <li>If Android asks, allow your browser to install apps, then tap <strong>Install</strong>.</li>
        </ol>
        <p className={styles.note}>The app is not on the Play Store yet, so Android shows these extra steps. It is only for Android phones.</p>
        <Link className={styles.web} to="/">Use it in the browser instead</Link>
      </main>
    </div>
  );
}
