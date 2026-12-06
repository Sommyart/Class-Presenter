// "Do not disturb while presenting" for the Android app. A small native plugin
// (DoNotDisturbPlugin) switches the phone to alarms-only while a presentation is
// open, so calls and notifications stay quiet but alarms still ring. Android
// asks the person to allow this once in the phone's settings.
//
// Everything here is safe to call anywhere: on the web, or in an older app
// build without the plugin, it quietly does nothing.
import { Capacitor, registerPlugin } from "@capacitor/core";

export type DndStatus = {
  /** The phone's Android version can do this. */
  supported: boolean;
  /** The person has allowed Do Not Disturb access for ClassPresenter. */
  granted: boolean;
  /** Calls and notifications are being silenced right now. */
  active: boolean;
};

type DoNotDisturbPlugin = {
  getStatus(): Promise<DndStatus>;
  openSettings(): Promise<void>;
  enable(): Promise<DndStatus>;
  disable(): Promise<DndStatus>;
};

const DoNotDisturb = registerPlugin<DoNotDisturbPlugin>("DoNotDisturb");

const PREFERENCE_KEY = "classpresenter.doNotDisturb";

function inApp(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

/** On unless the person turned it off. */
export function getDndPreference(): boolean {
  try {
    return window.localStorage.getItem(PREFERENCE_KEY) !== "off";
  } catch {
    return true;
  }
}

export function setDndPreference(on: boolean): void {
  try {
    window.localStorage.setItem(PREFERENCE_KEY, on ? "on" : "off");
  } catch {
    // Storage unavailable: the choice just will not be remembered.
  }
}

/** Null when this is not the Android app, or the app build is too old to have it. */
export async function getDndStatus(): Promise<DndStatus | null> {
  if (!inApp()) return null;
  try {
    return await DoNotDisturb.getStatus();
  } catch {
    return null;
  }
}

export async function openDndSettings(): Promise<void> {
  try {
    await DoNotDisturb.openSettings();
  } catch {
    // Nothing to open on this phone.
  }
}

/** Starts silencing, if the person wants it and has allowed access. */
export async function enableDnd(): Promise<DndStatus | null> {
  if (!inApp() || !getDndPreference()) return null;
  try {
    return await DoNotDisturb.enable();
  } catch {
    return null;
  }
}

export async function disableDnd(): Promise<void> {
  if (!inApp()) return;
  try {
    await DoNotDisturb.disable();
  } catch {
    // Not available: nothing was changed.
  }
}
