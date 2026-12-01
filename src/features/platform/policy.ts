export type OwnerState = "anonymous" | "denied" | "challenge" | "authorized";
type Identity = { id: string; email?: string; email_confirmed_at?: string; is_anonymous?: boolean };
type OwnerRecord = { user_id?: unknown; email?: unknown; mfa?: unknown };

// Identifies which verified account may complete invitation setup; this is not authorization.
export function isInvitedOwnerIdentity(user: Identity | null, configuredEmail: string | undefined) {
  const email = configuredEmail?.trim().toLowerCase();
  return Boolean(user && email && user.email_confirmed_at && !user.is_anonymous && user.email?.trim().toLowerCase() === email);
}

export async function checkOwner(
  user: Identity | null,
  configuredEmail: string | undefined,
  readOwnRecord: () => Promise<OwnerRecord | null>,
): Promise<OwnerState> {
  if (!user) return "anonymous";
  const email = configuredEmail?.trim().toLowerCase();
  if (!isInvitedOwnerIdentity(user, configuredEmail)) return "denied";
  const record = await readOwnRecord();
  if (record?.user_id !== user.id || record.email !== email) return "denied";
  if (record.mfa === true) return "authorized";
  return record.mfa === false ? "challenge" : "denied";
}
