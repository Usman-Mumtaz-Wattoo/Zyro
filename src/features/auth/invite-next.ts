export function invitationNext(value: unknown): string {
  if (typeof value !== "string") return "/workspace";
  return /^\/invite\?token=[0-9a-f]{64}$/.test(value) ? value : "/workspace";
}
