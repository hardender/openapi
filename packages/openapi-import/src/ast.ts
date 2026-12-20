export type KeywordName =
  "boolean" | "never" | "null" | "number" | "string" | "undefined" | "unknown";

export type TypeNode =
  | { readonly kind: "keyword"; readonly name: KeywordName }
  | {
      readonly kind: "literal";
      readonly text: string;
      readonly boolean?: boolean;
    }
  | {
      readonly kind: "reference";
      readonly name: string;
      readonly args?: readonly TypeNode[];
    }
  | { readonly kind: "array"; readonly element: TypeNode }
  | {
      readonly kind: "tuple";
      readonly elements: readonly TypeNode[];
      readonly rest?: TypeNode;
    }
  | { readonly kind: "union"; readonly types: readonly TypeNode[] }
  | { readonly kind: "intersection"; readonly types: readonly TypeNode[] }
  | { readonly kind: "object"; readonly members: readonly Member[] };

export type Member =
  | {
      readonly kind: "property";
      readonly name: string;
      readonly optional: boolean;
      readonly readonly: boolean;
      readonly type: TypeNode;
      readonly comment?: string;
    }
  | {
      readonly kind: "index";
      readonly parameter: string;
      readonly type: TypeNode;
    };

export const BOOLEAN: TypeNode = { kind: "keyword", name: "boolean" };
export const NEVER: TypeNode = { kind: "keyword", name: "never" };
export const NULL: TypeNode = { kind: "keyword", name: "null" };
export const NUMBER: TypeNode = { kind: "keyword", name: "number" };
export const STRING: TypeNode = { kind: "keyword", name: "string" };
export const UNKNOWN: TypeNode = { kind: "keyword", name: "unknown" };
export const TRUE: TypeNode = { kind: "literal", text: "true", boolean: true };
export const FALSE: TypeNode = {
  kind: "literal",
  text: "false",
  boolean: true,
};

const DEDUPED_KEYWORDS = new Set<KeywordName>([
  "boolean",
  "never",
  "null",
  "number",
  "string",
  "undefined",
]);

export function isPrimitive(type: TypeNode): boolean {
  return type.kind === "keyword" && DEDUPED_KEYWORDS.has(type.name);
}

function dedupe(types: readonly TypeNode[]): TypeNode[] {
  const seen = new Set<KeywordName>();
  const result: TypeNode[] = [];
  for (const type of types) {
    if (type.kind === "keyword" && DEDUPED_KEYWORDS.has(type.name)) {
      if (seen.has(type.name)) continue;
      seen.add(type.name);
    }
    result.push(type);
  }
  return result;
}

export function union(types: readonly TypeNode[]): TypeNode {
  if (types.length === 0) return NEVER;
  if (types.length === 1) return types[0]!;
  return { kind: "union", types: dedupe(types) };
}

export function nullable(type: TypeNode): TypeNode {
  return { kind: "union", types: [type, NULL] };
}

export function intersection(types: readonly TypeNode[]): TypeNode {
  if (types.length === 0) return NEVER;
  if (types.length === 1) return types[0]!;
  return { kind: "intersection", types: dedupe(types) };
}

export function array(element: TypeNode): TypeNode {
  return { kind: "array", element };
}

export function object(members: readonly Member[]): TypeNode {
  return { kind: "object", members };
}

export function reference(name: string, args?: readonly TypeNode[]): TypeNode {
  return args ? { kind: "reference", name, args } : { kind: "reference", name };
}

export function record(key: TypeNode, value: TypeNode): TypeNode {
  return reference("Record", [key, value]);
}

export function property(
  name: string,
  type: TypeNode,
  options: {
    optional?: boolean;
    readonly?: boolean;
    comment?: string | undefined;
  } = {},
): Member {
  return {
    kind: "property",
    name,
    optional: options.optional ?? false,
    readonly: options.readonly ?? false,
    type,
    ...(options.comment === undefined ? {} : { comment: options.comment }),
  };
}

export function indexSignature(parameter: string, type: TypeNode): Member {
  return { kind: "index", parameter, type };
}

export function literal(value: unknown): TypeNode {
  if (typeof value === "string")
    return { kind: "literal", text: JSON.stringify(value) };
  if (typeof value === "number")
    return { kind: "literal", text: numberText(value) };
  if (typeof value === "boolean") return value ? TRUE : FALSE;
  if (value === null) return NULL;
  if (Array.isArray(value)) {
    if (value.length === 0) return array(NEVER);
    return { kind: "tuple", elements: value.map(literal) };
  }
  if (typeof value === "object") {
    const members = Object.entries(value).map(([key, item]) =>
      property(key, literal(item)),
    );
    return members.length > 0 ? object(members) : record(STRING, NEVER);
  }
  return UNKNOWN;
}

function numberText(value: number): string {
  return value < 0 ? `-${String(Math.abs(value))}` : String(value);
}

const IDENTIFIER_RE = /^[A-Za-z_$][A-Za-z_$0-9]*$/;
const ESCAPED_CHARACTERS: Readonly<Record<string, string>> = {
  "\t": "\\t",
  "\v": "\\v",
  "\f": "\\f",
  "\b": "\\b",
  "\r": "\\r",
  "\n": "\\n",
  "\\": "\\\\",
  '"': '\\"',
  "\u2028": "\\u2028",
  "\u2029": "\\u2029",
  "\u0085": "\\u0085",
};

function unicodeEscape(character: string): string {
  return `\\u${character.charCodeAt(0).toString(16).toUpperCase().padStart(4, "0")}`;
}

export function stringLiteral(value: string): string {
  const escaped = value
    .replace(
      /[\\"\u0000-\u001f\u2028\u2029\u0085]/g,
      (character, offset: number, text: string) => {
        if (character === "\0") {
          const next = text.charCodeAt(offset + 1);
          return next >= 48 && next <= 57 ? "\\x00" : "\\0";
        }
        return ESCAPED_CHARACTERS[character] ?? unicodeEscape(character);
      },
    )
    .replace(/[^\u0000-\u007f]/g, unicodeEscape);
  return `"${escaped}"`;
}

export function propertyKey(name: string): string {
  if (String(Number(name)) === name && name[0] !== "-") return name;
  return IDENTIFIER_RE.test(name) ? name : stringLiteral(name);
}

export function indexedAccess(
  base: string,
  segments: readonly string[],
): string {
  return segments.reduce(
    (text, segment) => `${text}[${stringLiteral(segment)}]`,
    base,
  );
}

/**
 * Names that TypeScript resolves while it resolves `type` itself. Object members are
 * resolved later, so references inside them never make a declaration circular.
 */
export function eagerReferences(type: TypeNode): string[] {
  switch (type.kind) {
    case "reference":
      return [type.name, ...(type.args ?? []).flatMap(eagerReferences)];
    case "array":
      return eagerReferences(type.element);
    case "tuple":
      return [...type.elements, ...(type.rest ? [type.rest] : [])].flatMap(
        eagerReferences,
      );
    case "union":
    case "intersection":
      return type.types.flatMap(eagerReferences);
    default:
      return [];
  }
}

/** Renames the references that {@link eagerReferences} reports. */
export function renameEagerReferences(
  type: TypeNode,
  names: ReadonlyMap<string, string>,
): TypeNode {
  const rename = (node: TypeNode) => renameEagerReferences(node, names);
  switch (type.kind) {
    case "reference":
      return reference(
        names.get(type.name) ?? type.name,
        type.args?.map(rename),
      );
    case "array":
      return array(rename(type.element));
    case "tuple":
      return {
        ...type,
        elements: type.elements.map(rename),
        ...(type.rest ? { rest: rename(type.rest) } : {}),
      };
    case "union":
    case "intersection":
      return { ...type, types: type.types.map(rename) };
    default:
      return type;
  }
}

function needsParentheses(type: TypeNode): boolean {
  return type.kind === "union" || type.kind === "intersection";
}

export function printType(
  type: TypeNode,
  indent: string,
  unit: string,
): string {
  switch (type.kind) {
    case "keyword":
      return type.name;
    case "literal":
      return type.text;
    case "reference":
      return type.args
        ? `${type.name}<${type.args.map((arg) => printType(arg, indent, unit)).join(", ")}>`
        : type.name;
    case "array": {
      const element = printType(type.element, indent, unit);
      return needsParentheses(type.element) ? `(${element})[]` : `${element}[]`;
    }
    case "tuple": {
      const inner = indent + unit;
      const elements = type.elements.map(
        (element) => inner + printType(element, inner, unit),
      );
      if (type.rest)
        elements.push(`${inner}...${printType(type.rest, inner, unit)}`);
      return elements.length === 0
        ? "[]"
        : `[\n${elements.join(",\n")}\n${indent}]`;
    }
    case "union":
    case "intersection": {
      const separator = type.kind === "union" ? " | " : " & ";
      return type.types
        .map((member) => {
          const text = printType(member, indent, unit);
          return needsParentheses(member) ? `(${text})` : text;
        })
        .join(separator);
    }
    case "object":
      return type.members.length === 0
        ? "{}"
        : `{\n${printMembers(type.members, indent + unit, unit)}\n${indent}}`;
  }
}

function printComment(comment: string, indent: string): string {
  return `${indent}/*${comment.replace(/\n/g, `\n${indent}`)}*/\n`;
}

export function printMembers(
  members: readonly Member[],
  indent: string,
  unit: string,
): string {
  return members
    .map((member) => {
      if (member.kind === "index") {
        return `${indent}[${member.parameter}: string]: ${printType(member.type, indent, unit)};`;
      }
      const comment =
        member.comment === undefined
          ? ""
          : printComment(member.comment, indent);
      const modifier = member.readonly ? "readonly " : "";
      const optional = member.optional ? "?" : "";
      return `${comment}${indent}${modifier}${propertyKey(member.name)}${optional}: ${printType(member.type, indent, unit)};`;
    })
    .join("\n");
}
