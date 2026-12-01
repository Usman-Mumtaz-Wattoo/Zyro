/** Sample data used only to demonstrate ZYRO on the public landing page. Nothing here is read from or written to the app. */
import { Coffee, Leaf, Milk, NotebookPen, Package, Shirt } from "lucide-react";

export type Key = readonly [number, number];
/** Serialises scroll keyframes ("progress:value") for the engine's data-track attribute. */
export const track = (keys: readonly Key[]) => keys.map(([p, v]) => `${p}:${v}`).join(",");
const times = (keys: readonly Key[], f: number): Key[] => keys.map(([p, v]) => [p, Math.round(v * f)]);

export const products = [
  { id: "beans", name: "Arabica Beans 1kg", price: 1800, Icon: Coffee },
  { id: "tee", name: "Cotton Tee M", price: 1500, Icon: Shirt },
  { id: "tea", name: "Green Tea Box", price: 400, Icon: Leaf },
  { id: "rice", name: "Basmati Rice 5kg", price: 1320, Icon: Package },
  { id: "book", name: "Notebook A5", price: 350, Icon: NotebookPen },
  { id: "milk", name: "Fresh Milk 1L", price: 290, Icon: Milk },
] as const;

/** Checkout scene: 2 x beans, 1 x tee, 3 x tea = Rs 6,300 + 10% tax = Rs 6,930. */
export const pos = {
  add: { beans: 0.08, tee: 0.18, tea: 0.28 },
  subtotal: [[0, 0], [0.08, 0], [0.13, 1800], [0.18, 1800], [0.23, 3300], [0.28, 3300], [0.32, 3700], [0.36, 3700], [0.42, 5500], [0.44, 5500], [0.5, 6300]] as Key[],
};
export const posTracks = {
  subtotal: track(pos.subtotal),
  tax: track(times(pos.subtotal, 0.1)),
  total: track(times(pos.subtotal, 1.1)),
  qtyBeans: track([[0, 1], [0.36, 1], [0.42, 2]]),
  lineBeans: track([[0, 1800], [0.36, 1800], [0.42, 3600]]),
  qtyTea: track([[0, 1], [0.44, 1], [0.5, 3]]),
  lineTea: track([[0, 400], [0.44, 400], [0.5, 1200]]),
};

/** Inventory scene rows: stock reacts to the sale from the checkout scene, then a delivery arrives. */
export const stockRows = [
  { name: "Arabica Beans 1kg", unit: "Main Store", max: 48, keys: [[0, 24], [0.16, 24], [0.22, 22]] as Key[] },
  { name: "Cotton Tee M", unit: "Main Store", max: 48, keys: [[0, 18], [0.24, 18], [0.3, 17]] as Key[] },
  { name: "Green Tea Box", unit: "Main Store", max: 48, keys: [[0, 9], [0.32, 9], [0.38, 6], [0.66, 6], [0.78, 30]] as Key[], watch: true },
  { name: "Basmati Rice 5kg", unit: "Main Store", max: 48, keys: [[0, 40]] as Key[] },
  { name: "Notebook A5", unit: "Main Store", max: 48, keys: [[0, 31]] as Key[] },
];

/** Analytics scene: hourly sales in thousands of rupees, 9 AM to 8 PM. Sums to Rs 482,300. */
export const hourly = [12, 18, 26, 31, 44, 52, 48, 39, 47, 61, 58, 46.3];
export const hourLabels = ["9", "10", "11", "12", "1", "2", "3", "4", "5", "6", "7", "8"];
export const cumulative = hourly.reduce<number[]>((acc, v) => [...acc, (acc.at(-1) ?? 0) + v], []);

/** Branch scene: today's sales per branch sum to the same Rs 482,300. */
export const branches = [
  { id: "main", name: "Main Store", x: 18, y: 28, sales: 184500, staff: 7, note: "Flagship counter. Receives bulk deliveries." },
  { id: "market", name: "Market Branch", x: 80, y: 22, sales: 121300, staff: 5, note: "Busiest between 5 and 7 PM." },
  { id: "mall", name: "Mall Counter", x: 84, y: 64, sales: 96200, staff: 4, note: "Cashier-led counter with card payments." },
  { id: "outlet", name: "Outlet Store", x: 50, y: 88, sales: 48300, staff: 3, note: "Receives stock transfers from Main Store." },
  { id: "shop", name: "Neighbourhood Shop", x: 12, y: 70, sales: 32000, staff: 2, note: "Small team, one counter, daily sync." },
] as const;

/** Mirrors the app's real role grants (src/lib/permissions). */
export const roleNames = [
  { id: "OWNER", label: "Owner", blurb: "Runs the whole business and every branch." },
  { id: "MANAGER", label: "Manager", blurb: "Runs the counter, stock and team at assigned branches." },
  { id: "CASHIER", label: "Cashier", blurb: "Rings up sales and looks up receipts." },
  { id: "INVENTORY_MANAGER", label: "Inventory manager", blurb: "Keeps the catalog and shelf counts accurate." },
  { id: "ACCOUNTANT", label: "Accountant", blurb: "Reads sales and reports without touching the counter." },
] as const;
export const abilities = [
  { id: "sell", label: "Sell at the counter", roles: ["OWNER", "MANAGER", "CASHIER"] },
  { id: "sales", label: "View sales and receipts", roles: ["OWNER", "MANAGER", "CASHIER", "ACCOUNTANT"] },
  { id: "refund", label: "Refund sales", roles: ["OWNER", "MANAGER"] },
  { id: "catalog", label: "Edit catalog and stock", roles: ["OWNER", "MANAGER", "INVENTORY_MANAGER"] },
  { id: "reports", label: "Open reports", roles: ["OWNER", "MANAGER", "ACCOUNTANT"] },
  { id: "invite", label: "Invite staff", roles: ["OWNER", "MANAGER"] },
  { id: "settings", label: "Manage settings and team", roles: ["OWNER"] },
] as const;
