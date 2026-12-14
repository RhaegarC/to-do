import { describe, expect, it } from "vitest";
import {
  DELETION_CONFIRMATION,
  isFreshAuthentication,
  REAUTH_MAX_AGE_SECONDS,
} from "../../shared/account";

describe("account deletion gating", () => {
  it("requires the typed confirmation phrase", () => {
    expect(DELETION_CONFIRMATION).toBe("DELETE");
  });

  it("accepts only recent interactive authentication", () => {
    const now = 1_800_000_000_000;
    const nowSeconds = now / 1000;

    expect(isFreshAuthentication(nowSeconds - 60, now)).toBe(true);
    expect(isFreshAuthentication(nowSeconds - REAUTH_MAX_AGE_SECONDS, now)).toBe(true);
    expect(
      isFreshAuthentication(nowSeconds - REAUTH_MAX_AGE_SECONDS - 1, now),
    ).toBe(false);
    expect(isFreshAuthentication(null, now)).toBe(false);
    expect(isFreshAuthentication(nowSeconds + 60, now)).toBe(false);
  });
});
