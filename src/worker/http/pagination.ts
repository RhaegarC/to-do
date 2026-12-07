import { DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE } from "../../shared/constants";

export type CursorValue = Record<string, string>;

export function clampLimit(raw: unknown): number {
  const value = typeof raw === "number" ? raw : Number(raw);

  if (!Number.isFinite(value) || !Number.isInteger(value) || value < 1) {
    return DEFAULT_PAGE_SIZE;
  }

  return Math.min(value, MAX_PAGE_SIZE);
}

export function encodeCursor(value: CursorValue): string {
  return btoa(JSON.stringify(value))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

export function decodeCursor(raw: string): CursorValue | null {
  try {
    const base64 = raw.replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
    const parsed: unknown = JSON.parse(atob(padded));

    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      return null;
    }

    const entries = Object.entries(parsed);

    if (entries.some(([, value]) => typeof value !== "string")) {
      return null;
    }

    return Object.fromEntries(entries) as CursorValue;
  } catch {
    return null;
  }
}
