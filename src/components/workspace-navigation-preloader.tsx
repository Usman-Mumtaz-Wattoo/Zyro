"use client";

import { useCallback, useEffect, useRef } from "react";
import { usePathname, useRouter } from "next/navigation";

// Keep the two most recently visited pages warm after a server action invalidates
// the router cache. Also warm the primary action links on the current page.
export function WorkspaceNavigationPreloader() {
  const pathname = usePathname();
  const router = useRouter();
  const recent = useRef<string[]>([]);
  const actionLinks = useRef<string[]>([]);
  const current = useRef(pathname);
  const active = useRef(true);
  const timers = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());

  const warm = useCallback(function warmPage(href: string) {
    if (!active.current || current.current === href || document.visibilityState !== "visible") return;
    router.prefetch(href, {
      kind: "full" as NonNullable<Parameters<typeof router.prefetch>[1]>["kind"],
      onInvalidate: () => {
        if (!active.current || current.current === href ||
            (!recent.current.includes(href) && !actionLinks.current.includes(href))) return;
        const timer = setTimeout(() => {
          timers.current.delete(timer);
          warmPage(href);
        }, 350);
        timers.current.add(timer);
      },
    });
  }, [router]);

  useEffect(() => {
    active.current = true;
    const pendingTimers = timers.current;
    return () => {
      active.current = false;
      for (const timer of pendingTimers) clearTimeout(timer);
      pendingTimers.clear();
    };
  }, []);

  useEffect(() => {
    const previous = current.current;
    current.current = pathname;
    if (previous !== pathname) {
      recent.current = [previous, ...recent.current.filter(href => href !== previous && href !== pathname)].slice(0, 2);
    }
    actionLinks.current = [];

    // Wait until the current page has hydrated before doing optional background work.
    const timer = setTimeout(() => {
      const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
      if (!active.current || document.visibilityState !== "visible" || connection?.saveData) return;
      const links = Array.from(document.querySelectorAll<HTMLAnchorElement>(
        ".app-content .header-actions a[href], .app-topbar .quick-sale[href]",
      ));
      actionLinks.current = [...new Set(links.map(link => link.getAttribute("href") ?? "")
        .filter(href => href.startsWith("/workspace/") && !href.includes("/export") && !href.startsWith("/workspace/reports")))].slice(0, 2);
      for (const href of [...recent.current, ...actionLinks.current]) warm(href);
    }, 500);
    return () => clearTimeout(timer);
  }, [pathname, warm]);

  return null;
}
