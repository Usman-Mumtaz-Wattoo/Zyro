"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { MapPin, Store } from "lucide-react";
import styles from "./landing.module.css";

export function ScrollStory({ children }: { children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const media = matchMedia("(prefers-reduced-motion: reduce)");
    const scenes = Array.from(root.current!.querySelectorAll<HTMLElement>("[data-scene]"));
    let frame = 0;
    function paint() {
      frame = 0;
      const height = window.innerHeight;
      for (const scene of scenes) {
        const bounds = scene.getBoundingClientRect();
        if (bounds.bottom < 0 || bounds.top > height) continue;
        const stage = scene.firstElementChild as HTMLElement;
        const travel = Math.max(1, bounds.height - stage.offsetHeight);
        const progress = Math.max(0, Math.min(1, -bounds.top / travel));
        scene.style.setProperty("--p", progress.toFixed(4));
      }
    }
    function queue() {
      if (!frame && !media.matches) frame = requestAnimationFrame(paint);
    }
    const resize = new ResizeObserver(queue);
    scenes.forEach(scene => resize.observe(scene));
    media.addEventListener("change", queue);
    window.addEventListener("scroll", queue, { passive: true });
    window.addEventListener("resize", queue);
    queue();
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      media.removeEventListener("change", queue);
      window.removeEventListener("scroll", queue);
      window.removeEventListener("resize", queue);
    };
  }, []);
  return <div ref={root}>{children}</div>;
}

const branches = [
  { name: "Main store", role: "Owner", access: "Manage branch assignments across the business." },
  { name: "Market branch", role: "Manager", access: "Receive stock and manage the team at assigned locations." },
  { name: "Neighbourhood shop", role: "Cashier", access: "Ring up sales at an assigned counter." },
];

export function BranchMap() {
  const [selected, select] = useState(0);
  const branch = branches[selected];
  return <div className={styles.branchMap}>
    <div className={styles.streets} aria-hidden="true" />
    <div className={styles.mapNodes} role="group" aria-label="Explore example branches">
      {branches.map((item, i) => <button key={item.name} type="button" aria-pressed={selected === i} onClick={() => select(i)}><MapPin size={18} />{item.name}</button>)}
    </div>
    <div className={styles.branchDetail} aria-live="polite"><Store size={24} /><div><strong>{branch.role} access</strong><p>{branch.access}</p></div></div>
  </div>;
}

/** Gives the hero picture depth: it leans toward the pointer. Off for touch screens and reduced motion. */
export function HeroMotion({ children }: { children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = root.current!;
    const still = matchMedia("(prefers-reduced-motion: reduce), (pointer: coarse)");
    let frame = 0, x = 0, y = 0;
    function paint() { frame = 0; el.style.setProperty("--mx", x.toFixed(3)); el.style.setProperty("--my", y.toFixed(3)); }
    function move(event: PointerEvent) {
      if (still.matches) return;
      x = event.clientX / window.innerWidth * 2 - 1;
      y = event.clientY / window.innerHeight * 2 - 1;
      if (!frame) frame = requestAnimationFrame(paint);
    }
    window.addEventListener("pointermove", move, { passive: true });
    return () => { cancelAnimationFrame(frame); window.removeEventListener("pointermove", move); };
  }, []);
  return <div ref={root} className={styles.heroMotion}>{children}</div>;
}
