export type LandingPerformance = "lite" | "standard" | "high";

/** Use browser hints only; they do not grant access or affect page content. */
export function landingPerformance(): LandingPerformance {
  const device = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } };
  const cores = device.hardwareConcurrency;
  const memory = device.deviceMemory;
  if (device.connection?.saveData || (cores && cores <= 4) || (memory && memory <= 4)) return "lite";
  if (cores && cores >= 8 && (!memory || memory >= 8)) return "high";
  return "standard";
}
