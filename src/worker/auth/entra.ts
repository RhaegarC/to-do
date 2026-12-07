import {
  createRemoteJWKSet,
  decodeJwt,
  jwtVerify,
  type JWTVerifyGetKey,
} from "jose";
import type { Env } from "../types";
import { AuthError, type EntraClaims, type TokenVerifier } from "./types";

const remoteJwks = createRemoteJWKSet(
  new URL("https://login.microsoftonline.com/common/discovery/v2.0/keys"),
);

export type VerifyEntraOptions = {
  audience: string | string[];
  jwks: JWTVerifyGetKey;
};

export async function verifyEntraToken(
  token: string,
  options: VerifyEntraOptions,
): Promise<EntraClaims> {
  let decoded: ReturnType<typeof decodeJwt>;

  try {
    decoded = decodeJwt(token);
  } catch {
    throw new AuthError("invalid_token");
  }

  const tenantId = typeof decoded.tid === "string" ? decoded.tid : "";

  if (!tenantId) {
    throw new AuthError("invalid_token");
  }

  const issuer = `https://login.microsoftonline.com/${tenantId}/v2.0`;
  let payload: Awaited<ReturnType<typeof jwtVerify>>["payload"];

  try {
    ({ payload } = await jwtVerify(token, options.jwks, {
      issuer,
      audience: options.audience,
      algorithms: ["RS256"],
    }));
  } catch {
    throw new AuthError("invalid_token");
  }

  if (payload.ver !== "2.0") {
    throw new AuthError("invalid_token");
  }

  if (
    typeof payload.oid !== "string" ||
    !payload.oid ||
    typeof payload.tid !== "string" ||
    payload.tid !== tenantId
  ) {
    throw new AuthError("invalid_token");
  }

  const scopes = typeof payload.scp === "string" ? payload.scp.split(" ") : [];

  if (!scopes.includes("access_as_user")) {
    throw new AuthError("invalid_token");
  }

  return {
    oid: payload.oid,
    tid: payload.tid,
    name: typeof payload.name === "string" ? payload.name : undefined,
    preferred_username:
      typeof payload.preferred_username === "string" ? payload.preferred_username : undefined,
    email: typeof payload.email === "string" ? payload.email : undefined,
  };
}

export function getEntraAudience(
  env: Pick<Env, "ENTRA_API_CLIENT_ID" | "ENTRA_API_AUDIENCE">,
): string[] {
  const clientId = env.ENTRA_API_CLIENT_ID;
  const audience =
    env.ENTRA_API_AUDIENCE ?? (clientId ? `api://${clientId}` : undefined);

  return Array.from(
    new Set([clientId, audience].filter((value): value is string => Boolean(value))),
  );
}

export const verifyWithEnv: TokenVerifier = async (token, env: Env) => {
  const audience = getEntraAudience(env);

  if (audience.length === 0) {
    throw new AuthError("missing_config");
  }

  return verifyEntraToken(token, { audience, jwks: remoteJwks });
};
