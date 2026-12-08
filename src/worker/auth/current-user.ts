import type { AppContext } from "../http/errors";
import { ensureUser } from "./users";

export async function getCurrentUser(c: AppContext) {
  const claims = c.get("claims");

  if (!claims) {
    return null;
  }

  return (await ensureUser(c.env.DB, claims)).user;
}
