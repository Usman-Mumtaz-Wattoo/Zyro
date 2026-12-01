export const periods = { today: "Today", week: "Last 7 days", "30days": "Last 30 days", month: "This month", year: "This year" } as const;
export type Period = keyof typeof periods;
export function isPeriod(value: string | null): value is Period {
  return value !== null && Object.hasOwn(periods, value);
}
export type Totals = { gross: string; net: string; refunds: string; orders: number };
export type Bucket = { time: string; net: string; orders: number; gross: string };
export type Snapshot = {
  period: Period; asOf: string;
  inventory: { total: number; low: number; out: number; alerts: {id:string; name:string; empty:boolean}[] };
  sales: null | {
    current: Totals | null; previous: Totals | null; series: Bucket[];
    payments: {method: string; amount: string}[];
    products: {id:string; name:string; units:string; amount:string}[];
    recent: {id:string; invoice:string; time:string; customer:string|null; method:string; status:string; amount:string}[];
    tax: {fbr:string; pra:string; fee:string};
  };
};
export function money(minor: string | bigint) {
  const signed = BigInt(minor);
  const abs = signed < 0n ? -signed : signed;
  return (signed < 0n ? "−PKR " : "PKR ") + (abs/100n).toLocaleString("en-PK") + "." + String(abs%100n).padStart(2,"0");
}
export function average(gross: string, orders: number) {
  if (!orders) return 0n;
  return (BigInt(gross) + BigInt(orders)/2n) / BigInt(orders);
}
export function comparison(current: bigint, earlier?: bigint) {
  if (earlier === undefined || earlier <= 0n) return "No comparable baseline";
  const tenths = Number((current-earlier)*1000n/earlier)/10;
  return (tenths > 0 ? "+" : "") + tenths.toLocaleString("en-PK") + "% vs previous period";
}
export function localTime(time: string, options: Intl.DateTimeFormatOptions) {
  return new Date(time).toLocaleString("en-GB",{...options,timeZone:"Asia/Karachi"});
}
