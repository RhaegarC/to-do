import { isKillSwitchOn } from "../../shared/limits";
import { errorResponse, type AppContext } from "./errors";

export function killSwitchEnabled(env: { KILL_SWITCH?: string }): boolean {
  return isKillSwitchOn(env.KILL_SWITCH);
}

export function killSwitchResponse(c: AppContext) {
  c.header("Retry-After", "300");
  return errorResponse(
    c,
    503,
    "service_unavailable",
    "Imports and uploads are temporarily paused. Your lists are still available.",
  );
}
