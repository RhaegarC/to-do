export const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export type InviteStatus = "pending" | "accepted" | "revoked" | "expired";

export function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

export function emailMatches(left: string, right: string): boolean {
  return normalizeEmail(left) !== "" && normalizeEmail(left) === normalizeEmail(right);
}

export function generateInviteToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  let binary = "";

  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }

  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export async function hashInviteToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));

  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

export function inviteExpiry(now = new Date()): string {
  return new Date(now.getTime() + INVITE_TTL_MS).toISOString();
}

export function inviteStatus(
  invite: {
    expiresAt: string;
    acceptedAt: string | null;
    revokedAt: string | null;
  },
  now = new Date(),
): InviteStatus {
  if (invite.acceptedAt) {
    return "accepted";
  }

  if (invite.revokedAt) {
    return "revoked";
  }

  return new Date(invite.expiresAt).getTime() <= now.getTime() ? "expired" : "pending";
}
