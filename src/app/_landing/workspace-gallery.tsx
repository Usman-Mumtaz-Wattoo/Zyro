"use client";

import { ArrowLeft, ArrowRight, Boxes, ChartNoAxesCombined, LayoutDashboard, Moon, Package, ReceiptText, ScanLine, Sun, Users } from "lucide-react";
import Image from "next/image";
import { useRef, useState } from "react";
import styles from "./workspace-gallery.module.css";

export type WorkspaceScreenshot = { light: string; dark: string; title: string; alt: string };

const screenIcons = new Map([
  ["Business dashboard", LayoutDashboard],
  ["POS terminal", ScanLine],
  ["Sales history", ReceiptText],
  ["Product catalog", Package],
  ["Inventory control", Boxes],
  ["Business reports", ChartNoAxesCombined],
  ["Team access", Users],
]);

export function WorkspaceGallery({ slides }: { slides: WorkspaceScreenshot[] }) {
  const track = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(0);
  const [theme, setTheme] = useState<"light" | "dark">("dark");

  function goTo(index: number) {
    const element = track.current;
    if (!element) return;
    const page = Math.max(0, Math.min(index, slides.length - 1));
    const child = element.children[page];
    if (!child) return;
    const left = child.getBoundingClientRect().left - element.getBoundingClientRect().left + element.scrollLeft;
    element.scrollTo({ left });
  }

  return <section id="workspace-gallery" className={styles.section} aria-labelledby="workspace-gallery-title" aria-roledescription="carousel">
    <header className={styles.heading}>
      <div>
        <span className={styles.kicker}>Inside ZYRO</span>
        <h2 id="workspace-gallery-title">See the POS workspace in action.</h2>
        <p>Explore checkout, inventory, and the reports that show how your business is doing.</p>
      </div>
      <div className={styles.themeSwitch} role="group" aria-label="Screenshot theme">
        <button type="button" aria-pressed={theme === "light"} onClick={() => setTheme("light")}><Sun size={16} aria-hidden="true" /> Light</button>
        <button type="button" aria-pressed={theme === "dark"} onClick={() => setTheme("dark")}><Moon size={16} aria-hidden="true" /> Dark</button>
      </div>
    </header>
    <div className={styles.showcase}>
      <div className={styles.toolbar}>
        <p className={styles.position} aria-live="polite">
          <span className={styles.activeTitle}>{slides[active]?.title}</span>
          <span className={styles.count}>{active + 1} / {slides.length}</span>
        </p>
        <div className={styles.controls}>
          <button type="button" aria-label="Previous screenshot" aria-controls="workspace-gallery-track" disabled={active === 0} onClick={() => goTo(active - 1)}><ArrowLeft size={18} aria-hidden="true" /></button>
          <button type="button" aria-label="Next screenshot" aria-controls="workspace-gallery-track" disabled={active === slides.length - 1} onClick={() => goTo(active + 1)}><ArrowRight size={18} aria-hidden="true" /></button>
        </div>
      </div>
      <div
        id="workspace-gallery-track"
        ref={track}
        className={styles.track}
        tabIndex={0}
        role="group"
        aria-label="Business owner screenshots"
        onScroll={event => {
          const { clientWidth, scrollLeft } = event.currentTarget;
          if (clientWidth > 0) setActive(Math.max(0, Math.min(slides.length - 1, Math.round(scrollLeft / clientWidth))));
        }}
        onKeyDown={event => {
          if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
          event.preventDefault();
          goTo(active + (event.key === "ArrowRight" ? 1 : -1));
        }}
      >
        {slides.map((slide, index) => <figure key={slide.dark} className={styles.slide} aria-label={`${index + 1} of ${slides.length}: ${slide.title}`}>
          <div className={styles.screenshotFrame} data-theme={theme}>
            <Image src={slide[theme]} alt={`${slide.alt} in ${theme} mode`} fill sizes="(max-width: 720px) 94vw, (max-width: 1440px) 90vw, 1280px" className={styles.screenshot} />
          </div>
        </figure>)}
      </div>
      <div className={styles.screenPicker} role="group" aria-label="Choose a workspace screen">
        {slides.map((slide, index) => {
          const Icon = screenIcons.get(slide.title) ?? LayoutDashboard;
          return <button key={slide.dark} type="button" aria-current={index === active ? "true" : undefined}
            aria-controls="workspace-gallery-track" onClick={() => goTo(index)}>
            <Icon size={17} aria-hidden="true" />
            {slide.title}
          </button>;
        })}
      </div>
    </div>
  </section>;
}
