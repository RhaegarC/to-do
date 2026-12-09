export type RecurrenceFrequency = "daily" | "weekly" | "monthly" | "yearly";

export type RecurrenceEnd =
  | { type: "never" }
  | { type: "onDate"; date: string }
  | { type: "after"; count: number };

export type RecurrenceInput = {
  frequency: RecurrenceFrequency;
  interval: number;
  weekdays?: number[];
  monthDay?: number;
  month?: number;
  end: RecurrenceEnd;
};

export type ParsedRecurrence = {
  frequency: RecurrenceFrequency;
  interval: number;
  weekdays: number[];
  monthDay: number | null;
  month: number | null;
  until: string | null;
  count: number | null;
};

const WEEKDAYS = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"] as const;
const WEEKDAY_TO_NUMBER: Record<string, number> = {
  SU: 0,
  MO: 1,
  TU: 2,
  WE: 3,
  TH: 4,
  FR: 5,
  SA: 6,
};

export function buildRecurrenceRule(input: RecurrenceInput): string {
  const parts = [`FREQ=${input.frequency.toUpperCase()}`, `INTERVAL=${input.interval}`];

  if (input.frequency === "weekly" && input.weekdays?.length) {
    parts.push(
      `BYDAY=${[...new Set(input.weekdays)]
        .sort((left, right) => left - right)
        .map((day) => WEEKDAYS[day])
        .join(",")}`,
    );
  }

  if (input.frequency === "monthly" && input.monthDay) {
    parts.push(`BYMONTHDAY=${input.monthDay}`);
  }

  if (input.frequency === "yearly") {
    if (input.month) {
      parts.push(`BYMONTH=${input.month}`);
    }
    if (input.monthDay) {
      parts.push(`BYMONTHDAY=${input.monthDay}`);
    }
  }

  if (input.end.type === "after") {
    parts.push(`COUNT=${input.end.count}`);
  } else if (input.end.type === "onDate") {
    parts.push(`UNTIL=${input.end.date.replace(/-/g, "")}T235959Z`);
  }

  return parts.join(";");
}

export function parseRecurrenceRule(rule: string): ParsedRecurrence | null {
  const values = new Map<string, string>();

  for (const part of rule.split(";")) {
    const [key, value] = part.split("=");

    if (key && value) {
      values.set(key.toUpperCase(), value);
    }
  }

  const frequencyValue = values.get("FREQ")?.toLowerCase();

  if (
    frequencyValue !== "daily" &&
    frequencyValue !== "weekly" &&
    frequencyValue !== "monthly" &&
    frequencyValue !== "yearly"
  ) {
    return null;
  }

  const weekdays = (values.get("BYDAY") ?? "")
    .split(",")
    .map((day) => WEEKDAY_TO_NUMBER[day.toUpperCase()])
    .filter((day): day is number => day !== undefined);
  const until = values.get("UNTIL");
  const count = Number(values.get("COUNT"));
  const monthDay = Number(values.get("BYMONTHDAY"));
  const month = Number(values.get("BYMONTH"));

  return {
    frequency: frequencyValue,
    interval: Math.max(1, Number(values.get("INTERVAL") ?? "1") || 1),
    weekdays,
    monthDay: Number.isInteger(monthDay) && monthDay > 0 ? monthDay : null,
    month: Number.isInteger(month) && month > 0 ? month : null,
    until: until ? until.slice(0, 8) : null,
    count: Number.isInteger(count) && count > 0 ? count : null,
  };
}

type LocalParts = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
};

function localParts(date: Date, timeZone: string): LocalParts {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  const values = new Map(
    formatter
      .formatToParts(date)
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, part.value]),
  );

  return {
    year: Number(values.get("year")),
    month: Number(values.get("month")),
    day: Number(values.get("day")),
    hour: Number(values.get("hour")),
    minute: Number(values.get("minute")),
    second: Number(values.get("second")),
  };
}

function offsetAt(date: Date, timeZone: string): number {
  const parts = localParts(date, timeZone);

  return (
    Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second) -
    date.getTime()
  );
}

function sameParts(left: LocalParts, right: LocalParts): boolean {
  return (
    left.year === right.year &&
    left.month === right.month &&
    left.day === right.day &&
    left.hour === right.hour &&
    left.minute === right.minute &&
    left.second === right.second
  );
}

function partsToUtc(parts: LocalParts, timeZone: string, shiftHours = 0): Date {
  const adjusted = new Date(
    Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour + shiftHours, parts.minute, parts.second),
  );
  const target: LocalParts = {
    ...parts,
    day: adjusted.getUTCDate(),
    month: adjusted.getUTCMonth() + 1,
    year: adjusted.getUTCFullYear(),
    hour: adjusted.getUTCHours(),
  };
  const base = Date.UTC(
    target.year,
    target.month - 1,
    target.day,
    target.hour,
    target.minute,
    target.second,
  );
  let candidate = base;

  for (let index = 0; index < 3; index += 1) {
    candidate = base - offsetAt(new Date(candidate), timeZone);
  }

  const matches = [candidate - 3_600_000, candidate, candidate + 3_600_000].filter((value) =>
    sameParts(localParts(new Date(value), timeZone), target),
  );

  if (matches.length) {
    return new Date(Math.min(...matches));
  }

  if (shiftHours > 6) {
    return new Date(candidate);
  }

  return partsToUtc(parts, timeZone, shiftHours + 1);
}

function localDateKey(parts: LocalParts): string {
  return `${parts.year}-${String(parts.month).padStart(2, "0")}-${String(parts.day).padStart(2, "0")}`;
}

function dayOfWeek(parts: LocalParts): number {
  return new Date(Date.UTC(parts.year, parts.month - 1, parts.day)).getUTCDay();
}

function addDays(parts: LocalParts, days: number): LocalParts {
  const date = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + days));

  return {
    ...parts,
    year: date.getUTCFullYear(),
    month: date.getUTCMonth() + 1,
    day: date.getUTCDate(),
  };
}

function weekIndex(parts: LocalParts): number {
  const mondayOffset = (dayOfWeek(parts) + 6) % 7;
  const monday = addDays(parts, -mondayOffset);

  return Math.floor(
    (Date.UTC(monday.year, monday.month - 1, monday.day) - Date.UTC(1970, 0, 5)) /
      (7 * 86_400_000),
  );
}

function addMonths(parts: LocalParts, months: number, monthDay: number): LocalParts | null {
  const target = new Date(Date.UTC(parts.year, parts.month - 1 + months, 1));
  const year = target.getUTCFullYear();
  const month = target.getUTCMonth() + 1;
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();

  if (monthDay > daysInMonth) {
    return null;
  }

  return { ...parts, year, month, day: monthDay };
}

function nextWeekly(parts: LocalParts, parsed: ParsedRecurrence): LocalParts {
  const selected = parsed.weekdays.length ? parsed.weekdays : [dayOfWeek(parts)];
  const startWeek = weekIndex(parts);

  for (let offset = 1; offset <= 14 * parsed.interval + 7; offset += 1) {
    const candidate = addDays(parts, offset);
    const weeks = weekIndex(candidate) - startWeek;

    if (
      selected.includes(dayOfWeek(candidate)) &&
      weeks >= 0 &&
      weeks % parsed.interval === 0
    ) {
      return candidate;
    }
  }

  return addDays(parts, 7 * parsed.interval);
}

function nextLocalParts(
  parts: LocalParts,
  parsed: ParsedRecurrence,
): LocalParts | null {
  if (parsed.frequency === "daily") {
    return addDays(parts, parsed.interval);
  }

  if (parsed.frequency === "weekly") {
    return nextWeekly(parts, parsed);
  }

  if (parsed.frequency === "monthly") {
    if (!parsed.monthDay) {
      return null;
    }

    for (let index = 1; index <= 24; index += 1) {
      const candidate = addMonths(parts, index * parsed.interval, parsed.monthDay);

      if (candidate) {
        return candidate;
      }
    }

    return null;
  }

  const month = parsed.month ?? parts.month;
  const day = parsed.monthDay ?? parts.day;

  for (let index = 1; index <= 24; index += 1) {
    const year = parts.year + index * parsed.interval;
    const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();

    if (day <= daysInMonth) {
      return { ...parts, year, month, day };
    }
  }

  return null;
}

export function nextOccurrence(
  dueAt: string,
  timeZone: string,
  rule: string,
  existingCount: number,
): string | null {
  const parsed = parseRecurrenceRule(rule);

  if (!parsed) {
    return null;
  }

  if (parsed.count !== null && existingCount >= parsed.count) {
    return null;
  }

  const due = new Date(dueAt);

  if (Number.isNaN(due.getTime())) {
    return null;
  }

  const next = nextLocalParts(localParts(due, timeZone), parsed);

  if (!next) {
    return null;
  }

  if (parsed.until && localDateKey(next).replace(/-/g, "") > parsed.until) {
    return null;
  }

  return partsToUtc(next, timeZone).toISOString();
}

export function recurrenceSummary(rule: string): string {
  const parsed = parseRecurrenceRule(rule);

  if (!parsed) {
    return "Repeats";
  }

  const interval = parsed.interval > 1 ? `Every ${parsed.interval} ` : "";
  let summary: string;

  if (parsed.frequency === "daily") {
    summary = parsed.interval > 1 ? `${interval}days` : "Daily";
  } else if (parsed.frequency === "weekly") {
    const days = parsed.weekdays.length
      ? parsed.weekdays.map((day) => ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][day]).join(", ")
      : "";
    summary = parsed.interval > 1 ? `${interval}weeks` : "Weekly";
    if (days) {
      summary += ` on ${days}`;
    }
  } else if (parsed.frequency === "monthly") {
    summary = `${parsed.interval > 1 ? interval : ""}monthly on day ${parsed.monthDay ?? 1}`;
  } else {
    summary = `${parsed.interval > 1 ? interval : ""}yearly on ${parsed.month ?? 1}/${parsed.monthDay ?? 1}`;
  }

  if (parsed.count) {
    summary += `, ${parsed.count} times`;
  } else if (parsed.until) {
    summary += `, until ${parsed.until.slice(0, 4)}-${parsed.until.slice(4, 6)}-${parsed.until.slice(6, 8)}`;
  }

  return summary;
}
