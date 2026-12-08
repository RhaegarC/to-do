export const MAX_TASK_STEPS = 200;

export type TaskImportance = "low" | "normal" | "high";

export type CompletionFields = {
  completedAt: string | null;
  completedBy: string | null;
};

export function isValidTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value }).format();
    return true;
  } catch {
    return false;
  }
}

export function completionFields(
  completed: boolean,
  userId: string,
  now: string,
): CompletionFields {
  return completed
    ? { completedAt: now, completedBy: userId }
    : { completedAt: null, completedBy: null };
}

export function canMoveTask(recurrenceRule: string | null): boolean {
  return recurrenceRule === null || recurrenceRule === "";
}

export function stepCapReached(count: number): boolean {
  return count >= MAX_TASK_STEPS;
}
