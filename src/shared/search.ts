export function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, "\\$&");
}

export function buildSnippet(input: {
  title: string;
  notes: string;
  query: string;
  maxLength?: number;
}): string {
  const maxLength = input.maxLength ?? 160;
  const query = input.query.toLowerCase();
  const title = input.title;
  const notes = input.notes;
  const inTitle = title.toLowerCase().includes(query);
  const source = inTitle ? title : notes;
  const index = source.toLowerCase().indexOf(query);
  const start = index < 0 ? 0 : Math.max(0, index - Math.floor(maxLength / 2));
  const end = Math.min(source.length, start + maxLength);
  let snippet = source.slice(start, end).replace(/\s+/g, " ").trim();

  if (start > 0) {
    snippet = `…${snippet}`;
  }

  if (end < source.length) {
    snippet = `${snippet}…`;
  }

  return snippet;
}
