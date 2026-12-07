import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";
import { beforeAll, describe, expect, it } from "vitest";
import { getEntraAudience, verifyEntraToken, verifyWithEnv } from "../../worker/auth/entra";
import type { Env } from "../../worker/types";

const apiClientId = "api-client-id";
const tenantId = "tenant-id";
const issuer = `https://login.microsoftonline.com/${tenantId}/v2.0`;

let privateKey: CryptoKey;
let jwks: ReturnType<typeof createLocalJWKSet>;

beforeAll(async () => {
  const keys = await generateKeyPair("RS256", { extractable: true });
  const jwk = await exportJWK(keys.publicKey);

  jwk.kid = "test-key";
  jwk.alg = "RS256";
  jwk.use = "sig";

  privateKey = keys.privateKey;
  jwks = createLocalJWKSet({ keys: [jwk] });
});

function makeToken(
  overrides: {
    alg?: string;
    audience?: string;
    issuer?: string;
    oid?: string;
    scope?: string;
    tenant?: string;
    expiresIn?: string;
  } = {},
) {
  const payload = {
    oid: overrides.oid ?? "object-id",
    tid: overrides.tenant ?? tenantId,
    name: "Test User",
    preferred_username: "test@example.com",
    email: "test@example.com",
    scp: overrides.scope ?? "access_as_user",
    ver: "2.0",
  };
  const key =
    overrides.alg === "HS256" ? new TextEncoder().encode("not-an-rsa-key") : privateKey;

  return new SignJWT(payload)
    .setProtectedHeader({ alg: overrides.alg ?? "RS256", kid: "test-key" })
    .setIssuer(overrides.issuer ?? issuer)
    .setAudience(overrides.audience ?? apiClientId)
    .setIssuedAt()
    .setExpirationTime(overrides.expiresIn ?? "1h")
    .sign(key);
}

async function verify(token: string) {
  return verifyEntraToken(token, { audience: apiClientId, jwks });
}

describe("Entra token validation", () => {
  it("returns canonical claims for a valid RS256 token", async () => {
    const claims = await verify(await makeToken());

    expect(claims).toEqual({
      oid: "object-id",
      tid: tenantId,
      name: "Test User",
      preferred_username: "test@example.com",
      email: "test@example.com",
    });
  });

  it("accepts a scope list that contains access_as_user", async () => {
    const claims = await verify(await makeToken({ scope: "access_as_user Other.Read" }));

    expect(claims.oid).toBe("object-id");
  });

  it("rejects the wrong audience", async () => {
    await expect(verify(await makeToken({ audience: "other-api" }))).rejects.toThrow();
  });

  it("rejects an issuer that is not bound to the token tenant", async () => {
    await expect(
      verify(await makeToken({ issuer: "https://login.microsoftonline.com/other/v2.0" })),
    ).rejects.toThrow();
  });

  it("rejects a tenant/issuer mismatch", async () => {
    await expect(
      verify(await makeToken({ tenant: "other-tenant", issuer })),
    ).rejects.toThrow();
  });

  it("rejects a missing access_as_user scope", async () => {
    await expect(verify(await makeToken({ scope: "Tasks.Read" }))).rejects.toThrow();
  });

  it("rejects an expired token", async () => {
    await expect(verify(await makeToken({ expiresIn: "-1m" }))).rejects.toThrow();
  });

  it("rejects a non-RS256 token", async () => {
    await expect(verify(await makeToken({ alg: "HS256" }))).rejects.toThrow();
  });

  it("rejects a malformed token", async () => {
    await expect(verify("not-a-token")).rejects.toThrow();
  });

  it("derives the default audience from the API client ID", () => {
    expect(getEntraAudience({ ENTRA_API_CLIENT_ID: "client-id" })).toEqual([
      "client-id",
      "api://client-id",
    ]);
    expect(
      getEntraAudience({
        ENTRA_API_CLIENT_ID: "client-id",
        ENTRA_API_AUDIENCE: "api://custom",
      }),
    ).toEqual(["client-id", "api://custom"]);
    expect(getEntraAudience({})).toEqual([]);
  });

  it("fails fast when the Worker audience is not configured", async () => {
    await expect(verifyWithEnv("token", {} as Env)).rejects.toThrow();
  });
});
