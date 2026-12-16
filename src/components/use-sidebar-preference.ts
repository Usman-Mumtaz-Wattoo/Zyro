"use client";

import { useCallback, useSyncExternalStore } from "react";

const preferenceChanged = "zyro-sidebar-preference";
const fallbackPreferences = new Map<string, boolean>();

function subscribe(onChange: () => void) {
  window.addEventListener(preferenceChanged, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(preferenceChanged, onChange);
    window.removeEventListener("storage", onChange);
  };
}

function getServerSnapshot() {
  return false;
}

export function useSidebarPreference(key: string) {
  const collapsed = useSyncExternalStore(subscribe, () => {
    const fallback = fallbackPreferences.get(key);
    if (fallback !== undefined) return fallback;
    try {
      return localStorage.getItem(key) === "1";
    } catch {
      return false;
    }
  }, getServerSnapshot);

  const setCollapsed = useCallback((next: boolean) => {
    try {
      localStorage.setItem(key, next ? "1" : "0");
      fallbackPreferences.delete(key);
    } catch {
      fallbackPreferences.set(key, next);
    }
    window.dispatchEvent(new Event(preferenceChanged));
  }, [key]);

  return [collapsed, setCollapsed] as const;
}
