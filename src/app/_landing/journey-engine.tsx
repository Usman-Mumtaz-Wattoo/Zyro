"use client";

import { useEffect } from "react";
import { landingPerformance } from "./performance";

/**
 * Drives the landing page. It measures how far each [data-scene] has travelled and writes two CSS variables on it:
 *   --p  progress through the scene's pinned stage (0 to 1)
 *   --e  how far the scene has entered the viewport (0 to 1)
 * [data-track="p:v,p:v"] elements are numbers that follow --p (counters, bars).
 * With reduced motion (or a very short window) it freezes every scene in its finished state instead.
 */
type Track = { el: HTMLElement; keys: [number, number][]; prefix: string; suffix: string; dec: number; varName?: string; text: boolean; last: number };
type Scene = { el: HTMLElement; stage: HTMLElement; top: number; height: number; stageH: number; still: number; tracks: Track[]; p: number; e: number };

const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));

function sample(keys: [number, number][], p: number) {
  if (p <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    const [p1, v1] = keys[i], [p0, v0] = keys[i - 1];
    if (p <= p1) { const t = clamp((p - p0) / Math.max(1e-6, p1 - p0)); return v0 + (v1 - v0) * t * t * (3 - 2 * t); }
  }
  return keys[keys.length - 1][1];
}

export function JourneyEngine() {
  useEffect(() => {
    const root = document.querySelector<HTMLElement>("[data-journey]");
    if (!root) return;
    const performance = landingPerformance();
    const lite = performance === "lite";
    const precision = performance === "high" ? 5 : 4;
    const page = root.parentElement;
    if (page) page.dataset.performance = performance;
    const scenes: Scene[] = Array.from(root.querySelectorAll<HTMLElement>("[data-scene]")).map(el => ({
      el, stage: el.firstElementChild as HTMLElement, top: 0, height: 0, stageH: window.innerHeight, still: Number(el.dataset.still ?? 1), p: -1, e: -1,
      tracks: Array.from(el.querySelectorAll<HTMLElement>("[data-track]")).map(t => ({
        el: t, prefix: t.dataset.prefix ?? "", suffix: t.dataset.suffix ?? "", dec: Number(t.dataset.dec ?? 0), varName: t.dataset.var, text: t.hasAttribute("data-text"), last: NaN,
        keys: t.dataset.track!.split(",").map(k => k.split(":").map(Number) as [number, number]),
      })),
    }));
    const rail = Array.from(document.querySelectorAll<HTMLAnchorElement>("[data-rail] a"));
    const railTargets = rail.map(a => document.getElementById(a.dataset.for ?? a.hash.slice(1)));
    let railBounds: Array<{ top: number; height: number } | null> = [];
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    const fine = matchMedia("(pointer: fine)");
    const live = new Set<HTMLElement>();
    let frame = 0, pointerFrame = 0, still = false, lastPaint = 0;
    let tx = 0, ty = 0, cx = 0, cy = 0;

    const formats = new Map<number, Intl.NumberFormat>();
    const fmt = (v: number, t: Track) => {
      let format = formats.get(t.dec);
      if (!format) {
        format = new Intl.NumberFormat("en-US", { minimumFractionDigits: t.dec, maximumFractionDigits: t.dec });
        formats.set(t.dec, format);
      }
      return t.prefix + format.format(v) + t.suffix;
    };
    function apply(s: Scene, p: number, e: number) {
      if (Math.abs(p - s.p) > 0.0004) {
        s.p = p; s.el.style.setProperty("--p", p.toFixed(precision));
        for (const t of s.tracks) {
          const v = sample(t.keys, p);
          if (Math.abs(v - t.last) < 1e-3) continue;
          t.last = v;
          if (t.varName) t.el.style.setProperty(t.varName, v.toFixed(3));
          if (t.text) t.el.textContent = fmt(v, t);
        }
      }
      if (Math.abs(e - s.e) > 0.0004) { s.e = e; s.el.style.setProperty("--e", e.toFixed(precision)); }
      if (performance === "high") s.el.toggleAttribute("data-settled", e >= 0.9 && p <= 0.9);
    }
    function paint(time: number) {
      if (lite && time - lastPaint < 32) { frame = requestAnimationFrame(paint); return; }
      lastPaint = time;
      frame = 0;
      const vh = window.innerHeight;
      // Scene layout is measured on resize; scrolling reads only the journey's position.
      const rootTop = root!.getBoundingClientRect().top;
      const active = railBounds.map(r => !!r && rootTop + r.top < vh * 0.5 && rootTop + r.top + r.height > vh * 0.5);
      scenes.forEach(s => {
        const top = rootTop + s.top;
        if (top + s.height < -vh * 0.2 || top > vh * 1.2) return;
        const travel = Math.max(1, s.height - s.stageH);
        apply(s, clamp(-top / travel), clamp(1 - top / vh));
      });
      rail.forEach((a, index) => {
        if (active[index] === a.hasAttribute("aria-current")) return;
        if (active[index]) a.setAttribute("aria-current", "true"); else a.removeAttribute("aria-current");
      });
    }
    const queue = () => { if (!frame && !still) frame = requestAnimationFrame(paint); };
    function measure() {
      still = motion.matches || window.innerHeight < 560;
      root!.toggleAttribute("data-still", still);
      const rootTop = root!.getBoundingClientRect().top;
      scenes.forEach(s => {
        s.top = s.el.getBoundingClientRect().top - rootTop;
        s.height = s.el.offsetHeight;
        s.stageH = s.stage.offsetHeight || window.innerHeight;
      });
      railBounds = railTargets.map(el => el ? { top: el.getBoundingClientRect().top - rootTop, height: el.offsetHeight } : null);
      if (still) {
        cancelAnimationFrame(frame); frame = 0;
        scenes.forEach(s => { s.p = -1; s.e = -1; apply(s, s.still, 1); });
        rail.forEach(a => a.removeAttribute("aria-current"));
      } else queue();
    }

    function glide() {
      pointerFrame = 0;
      cx += (tx - cx) * 0.16; cy += (ty - cy) * 0.16;
      live.forEach(el => { el.style.setProperty("--mx", cx.toFixed(precision)); el.style.setProperty("--my", cy.toFixed(precision)); });
      if (Math.abs(tx - cx) + Math.abs(ty - cy) > 0.002) pointerFrame = requestAnimationFrame(glide);
    }
    function pointer(ev: PointerEvent) {
      if (still || lite || !fine.matches) return;
      tx = ev.clientX / window.innerWidth * 2 - 1; ty = ev.clientY / window.innerHeight * 2 - 1;
      if (!pointerFrame) pointerFrame = requestAnimationFrame(glide);
    }
    function jump(ev: MouseEvent) {
      const a = (ev.target as HTMLElement).closest<HTMLAnchorElement>("a[data-jump]");
      const target = a && document.getElementById(a.getAttribute("href")!.slice(1));
      if (!a || !target) return;
      ev.preventDefault();
      target.scrollIntoView({ behavior: motion.matches ? "auto" : "smooth", block: "start" });
      history.replaceState(null, "", a.getAttribute("href"));
    }

    const watcher = new IntersectionObserver(entries => entries.forEach(en => {
      const el = en.target as HTMLElement;
      if (en.isIntersecting) { live.add(el); el.setAttribute("data-live", ""); } else { live.delete(el); el.removeAttribute("data-live"); }
    }), { rootMargin: "15% 0px" });
    scenes.forEach(s => watcher.observe(s.el));
    const resize = new ResizeObserver(measure);
    resize.observe(root);

    window.addEventListener("scroll", queue, { passive: true });
    window.addEventListener("resize", measure);
    window.addEventListener("pointermove", pointer, { passive: true });
    document.addEventListener("click", jump);
    motion.addEventListener("change", measure);
    measure();
    return () => {
      cancelAnimationFrame(frame); cancelAnimationFrame(pointerFrame);
      watcher.disconnect(); resize.disconnect();
      window.removeEventListener("scroll", queue);
      window.removeEventListener("resize", measure);
      window.removeEventListener("pointermove", pointer);
      document.removeEventListener("click", jump);
      motion.removeEventListener("change", measure);
      if (page) delete page.dataset.performance;
    };
  }, []);
  return null;
}
