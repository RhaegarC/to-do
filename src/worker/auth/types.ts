import type { Env } from "../types";

export type EntraClaims = {
  oid: string;
  tid: string;
  name?: string;
  preferred_username?: string;
  email?: string;
  iat?: number;
};

export type TokenVerifier = (token: string, env: Env) => Promise<EntraClaims>;

export class AuthError extends Error {
  readonly code: "invalid_token" | "missing_config";

  constructor(code: "invalid_token" | "missing_config") {
    super(code);
    this.name = "AuthError";
    this.code = code;
  }
}
