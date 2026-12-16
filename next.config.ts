import type { NextConfig } from "next";
import { mkdirSync, readdirSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";

function prepareWindowsRouteFolders() {
  const project = process.cwd();
  const output = resolve(project, process.env.NEXT_DIST_DIR || ".next-production");
  if (!output.startsWith(project + sep)) throw new Error("Build output must stay inside the project.");
  const source = join(project, "src", "app");
  const routes = [source];
  for (let index = 0; index < routes.length; index++) {
    for (const entry of readdirSync(routes[index], { withFileTypes: true })) {
      if (entry.isDirectory()) routes.push(join(routes[index], entry.name));
    }
  }
  for (const route of routes) {
    const suffix = relative(source, route);
    mkdirSync(join(output, "server", "app", suffix), { recursive: true });
    mkdirSync(join(output, "types", "app", suffix), { recursive: true });
    mkdirSync(join(output, "static", "chunks", "app", suffix), { recursive: true });
    if (suffix && readdirSync(route).some((file) => /^page\.[jt]sx?$/.test(file))) {
      mkdirSync(join(output, "server", "app", `${suffix}.segments`, route.split(sep).at(-1)!), { recursive: true });
    }
  }
  mkdirSync(join(output, "server", "app", "_not-found.segments", "_not-found"), { recursive: true });
  mkdirSync(join(output, "server", "app", "_global-error.segments", "_global-error"), { recursive: true });
}

const config: NextConfig = {
  // Keep Next's parallel prerender workers from hitting this Windows workspace's
  // intermittent EPERM while creating generated route directories.
  experimental: { cpus: 1, staleTimes: { dynamic: 30, static: 180 } },
  // `next dev` blocks asset, HMR and module requests from any host other than
  // localhost. Through a tunnel that leaves the page as unhydrated server HTML,
  // so the scroll-driven 3D scenes never start. Production builds ignore this.
  allowedDevOrigins: ["*.trycloudflare.com", "*.ngrok-free.app", "*.ngrok.app", "*.loca.lt"],
  // Keep production output separate from the running development server.
  distDir: process.env.NEXT_DIST_DIR ?? (process.env.NODE_ENV === "production" ? ".next-production" : ".next"),
  ...(process.platform === "win32" && process.env.NODE_ENV === "production" ? {
    webpack(config) {
      prepareWindowsRouteFolders();
      return config;
    },
  } : {}),
  poweredByHeader: false,
  async headers() {
    return [{ source: "/(.*)", headers: [
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "X-Frame-Options", value: "DENY" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=()" }
    ] }];
  }
};
export default config;

