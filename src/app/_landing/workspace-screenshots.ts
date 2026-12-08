import "server-only";

import { stat } from "node:fs/promises";
import path from "node:path";
import type { WorkspaceScreenshot } from "./workspace-gallery";

const captures = [
  { name: "dashboard", title: "Business dashboard", alt: "Business owner dashboard with revenue, orders, and inventory metrics" },
  { name: "pos", title: "POS terminal", alt: "ZYRO checkout screen with a product catalog and cart" },
  { name: "sales", title: "Sales history", alt: "Sales history with invoices and payment filters" },
  { name: "catalog", title: "Product catalog", alt: "Product catalog with categories, prices, and stock details" },
  { name: "inventory", title: "Inventory control", alt: "Inventory overview with branch stock and reorder levels" },
  { name: "reports", title: "Business reports", alt: "Business reports with date filters and sales summaries" },
  { name: "team", title: "Team access", alt: "Team access screen with roles and branch assignments" },
];

export async function workspaceScreenshots(): Promise<WorkspaceScreenshot[]> {
  const images = await Promise.all(captures.map(async ({ name, title, alt }) => {
    const light = `/workspace-preview/${name}-light.webp`;
    const dark = `/workspace-preview/${name}-dark.webp`;
    const files = await Promise.all([light, dark].map(src => stat(path.join(process.cwd(), "public", src.slice(1))).catch(() => null)));
    return files.every(file => file?.isFile() && file.size > 0) ? { light, dark, title, alt } : null;
  }));
  return images.filter(image => image !== null);
}
