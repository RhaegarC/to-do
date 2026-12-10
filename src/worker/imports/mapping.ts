import { graphRecurrenceToRule } from "../../shared/recurrence";

// Graph can return Windows time-zone names. Intl only understands IANA names,
// so map the common zones To Do returns before asking Intl to validate.
const WINDOWS_TIME_ZONES: Record<string, string> = {
  "Dateline Standard Time": "Etc/GMT+12",
  "Hawaiian Standard Time": "Pacific/Honolulu",
  "Alaskan Standard Time": "America/Anchorage",
  "Pacific Standard Time": "America/Los_Angeles",
  "US Mountain Standard Time": "America/Phoenix",
  "Mountain Standard Time": "America/Denver",
  "Central Standard Time": "America/Chicago",
  "Central America Standard Time": "America/Guatemala",
  "Eastern Standard Time": "America/New_York",
  "Atlantic Standard Time": "America/Halifax",
  "Newfoundland Standard Time": "America/St_Johns",
  "E. South America Standard Time": "America/Sao_Paulo",
  "Argentina Standard Time": "America/Argentina/Buenos_Aires",
  "GMT Standard Time": "Europe/London",
  "W. Europe Standard Time": "Europe/Berlin",
  "Central Europe Standard Time": "Europe/Budapest",
  "Romance Standard Time": "Europe/Paris",
  "E. Europe Standard Time": "Europe/Chisinau",
  "FLE Standard Time": "Europe/Kyiv",
  "Turkey Standard Time": "Europe/Istanbul",
  "Russian Standard Time": "Europe/Moscow",
  "Arab Standard Time": "Asia/Riyadh",
  "Arabian Standard Time": "Asia/Dubai",
  "Iran Standard Time": "Asia/Tehran",
  "India Standard Time": "Asia/Kolkata",
  "Pakistan Standard Time": "Asia/Karachi",
  "China Standard Time": "Asia/Shanghai",
  "Tokyo Standard Time": "Asia/Tokyo",
  "Korea Standard Time": "Asia/Seoul",
  "AUS Eastern Standard Time": "Australia/Sydney",
  "New Zealand Standard Time": "Pacific/Auckland",
};

export type GraphDateTime = {
  dateTime: string;
  timeZone?: string;
};

export type GraphChecklistItem = {
  id: string;
  displayName: string;
  isChecked?: boolean;
  createdDateTime?: string;
};

export type GraphLinkedResource = {
  id: string;
  displayName?: string;
  applicationName?: string;
  webUrl: string;
};

export type GraphRecurrence = Record<string, unknown>;

export type GraphAttachment = {
  id: string;
  name?: string;
  contentType?: string;
  size?: number;
};

export type GraphTodoList = {
  id: string;
  displayName: string;
  isOwner?: boolean;
  isShared?: boolean;
  wellknownListName?: string;
};

export type GraphTodoTask = {
  id: string;
  title?: string;
  body?: { content?: string };
  importance?: string;
  status?: string;
  dueDateTime?: GraphDateTime | null;
  startDateTime?: GraphDateTime | null;
  reminderDateTime?: GraphDateTime | null;
  completedDateTime?: GraphDateTime | null;
  createdDateTime?: string;
  lastModifiedDateTime?: string;
  recurrence?: GraphRecurrence | null;
  checklistItems?: GraphChecklistItem[];
  linkedResources?: GraphLinkedResource[];
  attachments?: GraphAttachment[];
};

export type MappedTask = {
  title: string;
  notes: string;
  dueAt: string | null;
  dueTimeZone: string | null;
  startAt: string | null;
  reminderAt: string | null;
  importance: "low" | "normal" | "high";
  completedAt: string | null;
  recurrenceRaw: string | null;
  recurrenceRule: string | null;
  recurrenceTimeZone: string | null;
  recurrenceStatus: "none" | "ok" | "unsupported";
  createdAt: string | null;
  updatedAt: string | null;
  steps: Array<{ graphId: string; title: string; isCompleted: boolean }>;
  linkedResources: Array<{
    graphId: string;
    displayName: string | null;
    applicationName: string | null;
    url: string;
  }>;
  attachments: Array<{
    graphId: string;
    fileName: string;
    contentType: string;
    sizeBytes: number;
  }>;
  truncatedTitle: boolean;
  truncatedNotes: boolean;
};

function zoneOffsetMs(instant: number, timeZone: string): number | null {
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hour12: false,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    }).formatToParts(new Date(instant));
    const get = (type: string) => Number(parts.find((part) => part.type === type)?.value);
    const hour = get("hour") % 24;
    const wallAsUtc = Date.UTC(
      get("year"),
      get("month") - 1,
      get("day"),
      hour,
      get("minute"),
      get("second"),
    );

    return wallAsUtc - Math.floor(instant / 1000) * 1000;
  } catch {
    return null;
  }
}

/**
 * Graph sends a wall-clock dateTime plus a separate time zone. Storing the
 * wall clock as UTC would shift the task's date for users west of that zone,
 * so resolve the zone to a real instant when Intl recognises it.
 */
function zonedWallTimeToIso(dateTime: string, timeZone: string | undefined): string | null {
  if (!timeZone || ["UTC", "Etc/UTC"].includes(timeZone)) {
    return null;
  }

  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?$/.exec(
    dateTime,
  );

  if (!match) {
    return null;
  }

  const wallAsUtc = Date.UTC(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3]),
    Number(match[4]),
    Number(match[5]),
    Number(match[6] ?? 0),
  );
  let instant = wallAsUtc;

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const offset = zoneOffsetMs(instant, timeZone);

    if (offset === null) {
      return null;
    }

    const adjusted = wallAsUtc - offset;

    if (adjusted === instant) {
      return new Date(instant).toISOString();
    }

    instant = adjusted;
  }

  return new Date(instant).toISOString();
}

function normalizeDateTime(value: GraphDateTime | null | undefined): string | null {
  if (!value?.dateTime) {
    return null;
  }

  if (!/(?:Z|[+-]\d{2}:\d{2})$/.test(value.dateTime)) {
    const zoned = zonedWallTimeToIso(
      value.dateTime,
      normalizeTimeZone(value.timeZone) ?? undefined,
    );

    if (zoned) {
      return zoned;
    }
  }

  const withZone = /(?:Z|[+-]\d{2}:\d{2})$/.test(value.dateTime)
    ? value.dateTime
    : `${value.dateTime}Z`;
  const date = new Date(withZone);

  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
}

function graphImportance(value: string | undefined): "low" | "normal" | "high" {
  return value === "low" || value === "high" ? value : "normal";
}

function normalizeTimeZone(value: string | undefined): string | null {
  if (!value) {
    return "UTC";
  }

  if (["UTC", "Etc/UTC", "utc"].includes(value)) {
    return "UTC";
  }

  const candidate = WINDOWS_TIME_ZONES[value] ?? value;

  try {
    new Intl.DateTimeFormat("en-US", { timeZone: candidate }).format(new Date());
    return candidate;
  } catch {
    return null;
  }
}

export function mapGraphList(list: GraphTodoList): {
  name: string;
  importedFromShared: boolean;
  defaultHint: boolean;
  truncated: boolean;
} {
  const trimmed = (list.displayName || "Imported list").trim() || "Imported list";

  return {
    name: trimmed.slice(0, 200),
    importedFromShared: list.isOwner === false,
    defaultHint: list.wellknownListName === "defaultList",
    truncated: trimmed.length > 200,
  };
}

export function mapGraphTask(task: GraphTodoTask): MappedTask {
  const rawTitle = (task.title || "Imported task").trim() || "Imported task";
  const rawNotes = task.body?.content ?? "";
  const recurrence = task.recurrence ?? null;
  const dueAt = normalizeDateTime(task.dueDateTime);
  const recurrenceTimeZone = recurrence
    ? normalizeTimeZone(task.dueDateTime?.timeZone)
    : null;
  const normalizedRule = recurrence ? graphRecurrenceToRule(recurrence) : null;
  const recurrenceStatus = !recurrence
    ? "none"
    : normalizedRule && dueAt && recurrenceTimeZone
      ? "ok"
      : "unsupported";

  return {
    title: rawTitle.slice(0, 1_000),
    notes: rawNotes.slice(0, 100_000),
    dueAt,
    dueTimeZone: task.dueDateTime?.timeZone ?? null,
    startAt: normalizeDateTime(task.startDateTime),
    reminderAt: normalizeDateTime(task.reminderDateTime),
    importance: graphImportance(task.importance),
    completedAt:
      task.status === "completed" ? normalizeDateTime(task.completedDateTime) : null,
    recurrenceRaw: recurrence ? JSON.stringify(recurrence) : null,
    recurrenceRule: recurrenceStatus === "ok" ? normalizedRule : null,
    recurrenceTimeZone,
    recurrenceStatus,
    createdAt: normalizeDateTime(
      task.createdDateTime ? { dateTime: task.createdDateTime } : null,
    ),
    updatedAt: normalizeDateTime(
      task.lastModifiedDateTime ? { dateTime: task.lastModifiedDateTime } : null,
    ),
    steps: (task.checklistItems ?? []).map((step) => ({
      graphId: step.id,
      title: (step.displayName || "Step").trim().slice(0, 500),
      isCompleted: Boolean(step.isChecked),
    })),
    linkedResources: (task.linkedResources ?? []).map((link) => ({
      graphId: link.id,
      displayName: link.displayName ?? null,
      applicationName: link.applicationName ?? null,
      url: link.webUrl,
    })),
    attachments: (task.attachments ?? [])
      .filter((attachment) => Boolean(attachment.id))
      .map((attachment) => ({
        graphId: attachment.id,
        fileName: attachment.name ?? "attachment",
        contentType: attachment.contentType ?? "application/octet-stream",
        sizeBytes: Number.isFinite(attachment.size) ? Math.max(0, attachment.size!) : 0,
      })),
    truncatedTitle: rawTitle.length > 1_000,
    truncatedNotes: rawNotes.length > 100_000,
  };
}

export function isGraphListIncluded(list: GraphTodoList, includeShared: boolean): boolean {
  return list.isOwner !== false || includeShared;
}
