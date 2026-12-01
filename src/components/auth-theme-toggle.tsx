"use client";
import { useSyncExternalStore } from "react";
import { Moon, Sun } from "lucide-react";

function subscribe(callback: () => void) {
  window.addEventListener("pos-theme-change", callback);
  return () => window.removeEventListener("pos-theme-change", callback);
}

export function AuthThemeToggle() {
  const dark = useSyncExternalStore(subscribe, () => document.documentElement.classList.contains("dark"), () => false);
  function toggle() {
    document.documentElement.classList.toggle("dark", !dark);
    document.documentElement.classList.toggle("light", dark);
    try { localStorage.setItem("pos_theme", dark ? "light" : "dark"); } catch { /* storage may be unavailable */ }
    window.dispatchEvent(new Event("pos-theme-change"));
  }
  return <button type="button" className="auth-theme-toggle" onClick={toggle} aria-label={dark ? "Switch to light mode" : "Switch to dark mode"} title={dark ? "Switch to light mode" : "Switch to dark mode"}>{dark ? <Sun size={19} /> : <Moon size={19} />}</button>;
}
