import type { CapacitorConfig } from "@capacitor/cli";

// The Android app is a native shell around the live ClassPresenter site, so every
// web update reaches phones without publishing a new app version. Native
// plugins (screen orientation, back button, keep awake) are reached through the
// Capacitor bridge, which the shell injects into the page.
const config: CapacitorConfig = {
  appId: "online.sommyartimagery.classpresenter",
  appName: "ClassPresenter",
  webDir: "dist",
  server: {
    url: "https://presenter.sommyartimagery.online",
    androidScheme: "https",
    errorPath: "offline.html",
  },
  android: {
    allowMixedContent: false,
    backgroundColor: "#16131F",
  },
};

export default config;
