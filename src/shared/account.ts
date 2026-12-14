export const DELETION_CONFIRMATION = "DELETE";
export const REAUTH_MAX_AGE_SECONDS = 5 * 60;

export function isFreshAuthentication(
  issuedAt: number | null | undefined,
  now = Date.now(),
): boolean {
  if (typeof issuedAt !== "number" || !Number.isFinite(issuedAt)) {
    return false;
  }

  const age = now / 1000 - issuedAt;

  return age >= 0 && age <= REAUTH_MAX_AGE_SECONDS;
}
