export const API_RATE_LIMIT_PER_MINUTE = 120;
export const IMPORT_TICK_RATE_LIMIT_PER_MINUTE = 120;
export const UPLOAD_RATE_LIMIT_PER_MINUTE = 30;
export const INVITE_RATE_LIMIT_PER_HOUR = 20;
export const INVITE_PREVIEW_RATE_LIMIT_PER_MINUTE = 30;
export const EXPORT_RATE_LIMIT_PER_HOUR = 1;

export function isKillSwitchOn(value: string | undefined): boolean {
  return value?.trim().toLowerCase() === "true" || value?.trim() === "1";
}
