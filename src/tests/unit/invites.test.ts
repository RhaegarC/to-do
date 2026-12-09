import { describe, expect, it } from "vitest";
import {
  INVITE_TTL_MS,
  emailMatches,
  generateInviteToken,
  hashInviteToken,
  inviteStatus,
  normalizeEmail,
} from "../../shared/invites";
import { buildInviteEmail } from "../../worker/email/template";
import { SlidingWindowLimiter } from "../../worker/http/rate-limit";

const now = new Date("2026-12-09T00:00:00.000Z");

describe("invitation tokens and email matching", () => {
  it("normalizes emails and compares case-insensitively", () => {
    expect(normalizeEmail("  User@Example.COM ")).toBe("user@example.com");
    expect(emailMatches("User@Example.COM", "user@example.com")).toBe(true);
    expect(emailMatches("other@example.com", "user@example.com")).toBe(false);
    expect(emailMatches("", "user@example.com")).toBe(false);
  });

  it("generates 256-bit tokens and stores only a hex SHA-256 hash", async () => {
    const token = generateInviteToken();
    const second = generateInviteToken();
    const hash = await hashInviteToken(token);

    expect(token).toHaveLength(43);
    expect(second).not.toBe(token);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).not.toBe(token);
    expect(await hashInviteToken(token)).toBe(hash);
  });

  it("expires invitations after seven days", () => {
    expect(INVITE_TTL_MS).toBe(7 * 24 * 60 * 60 * 1000);
  });

  it("derives pending, accepted, revoked, and expired states", () => {
    const future = new Date(now.getTime() + 60_000).toISOString();
    const past = new Date(now.getTime() - 60_000).toISOString();

    expect(inviteStatus({ expiresAt: future, acceptedAt: null, revokedAt: null }, now)).toBe(
      "pending",
    );
    expect(inviteStatus({ expiresAt: future, acceptedAt: past, revokedAt: null }, now)).toBe(
      "accepted",
    );
    expect(inviteStatus({ expiresAt: future, acceptedAt: null, revokedAt: past }, now)).toBe(
      "revoked",
    );
    expect(inviteStatus({ expiresAt: past, acceptedAt: null, revokedAt: null }, now)).toBe(
      "expired",
    );
  });
});

describe("invite email", () => {
  it("contains the list, inviter, link, and no task content", () => {
    const email = buildInviteEmail({
      listName: "Roadmap",
      inviterName: "Tony",
      inviteUrl: "https://app.example/invite/token",
    });

    expect(email.subject).toContain("Roadmap");
    expect(email.text).toContain("Tony");
    expect(email.text).toContain("https://app.example/invite/token");
    expect(email.html).toContain("https://app.example/invite/token");
    expect(email.text.toLowerCase()).not.toContain("task");
  });

  it("escapes HTML in user-controlled names", () => {
    const email = buildInviteEmail({
      listName: "<script>alert(1)</script>",
      inviterName: "<b>Tony</b>",
      inviteUrl: "https://app.example/invite/token",
    });

    expect(email.html).not.toContain("<script>");
    expect(email.html).not.toContain("<b>Tony</b>");
    expect(email.html).toContain("&lt;script&gt;");
  });
});

describe("rate limiter", () => {
  it("allows the limit and returns a retry delay after it is exhausted", () => {
    const limiter = new SlidingWindowLimiter();
    const start = 1_000_000;

    for (let index = 0; index < 30; index += 1) {
      expect(limiter.check("ip", 30, 60_000, start + index).allowed).toBe(true);
    }

    const denied = limiter.check("ip", 30, 60_000, start + 30);
    expect(denied.allowed).toBe(false);
    if (!denied.allowed) {
      expect(denied.retryAfterSeconds).toBeGreaterThan(0);
    }

    expect(limiter.check("ip", 30, 60_000, start + 60_001).allowed).toBe(true);
  });
});
