const LINE_BREAK_RE = /\r?\n/g;
const COMMENT_END_RE = /\*\//g;
const TAGGED_FIELDS = ["description", "default", "example"] as const;

function continueLines(value: string): string {
  return value.trim().replace(LINE_BREAK_RE, "\n *     ");
}

function serialize(value: unknown): string {
  return String(
    typeof value === "object" ? JSON.stringify(value, null, 2) : value,
  );
}

export function documentationComment(source: unknown): string | undefined {
  if (!source || typeof source !== "object" || Array.isArray(source))
    return undefined;
  const object = source as Record<string, unknown>;
  const lines: string[] = [];
  if (object.title) lines.push(continueLines(String(object.title)));
  if (object.summary) lines.push(continueLines(String(object.summary)));
  if (object.format) lines.push(`Format: ${String(object.format)}`);
  if (object.deprecated) lines.push("@deprecated");
  for (const field of TAGGED_FIELDS) {
    const value = object[field];
    if (value === undefined) continue;
    if (value === "" && field === "description") continue;
    lines.push(`@${field} ${continueLines(serialize(value))}`);
  }
  if (Array.isArray(object.examples)) {
    for (const example of object.examples) {
      lines.push(`@example ${continueLines(serialize(example))}`);
    }
  }
  if ("const" in object) lines.push("@constant");
  if (object.enum) {
    let type = "unknown";
    if (Array.isArray(object.type)) type = object.type.join("|");
    else if (typeof object.type === "string") type = object.type;
    lines.push(`@enum {${type}${object.nullable ? "|null" : ""}}`);
  }
  if (lines.length === 0) return undefined;
  const multiline =
    lines.length > 1 || lines.some((line) => line.includes("\n"));
  const text = multiline
    ? `*\n * ${lines.join("\n * ")}\n `
    : `* ${lines[0]!} `;
  return text.replace(COMMENT_END_RE, "*\\/");
}
