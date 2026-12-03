import { useEffect, useState } from "react";
import { isNativeApp } from "./nativeApp";

/**
 * True when the person is using touch (a phone or tablet, or the Android app)
 * rather than a mouse. Drives the swipe and tap controls and the compact bar.
 */
export function useTouchMode(): boolean {
  const read = () => {
    if (isNativeApp()) return true;
    try {
      return window.matchMedia("(pointer: coarse)").matches;
    } catch {
      return false;
    }
  };
  const [touch, setTouch] = useState<boolean>(read);

  useEffect(() => {
    let query: MediaQueryList;
    try {
      query = window.matchMedia("(pointer: coarse)");
    } catch {
      return;
    }
    const onChange = () => setTouch(read());
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return touch;
}
