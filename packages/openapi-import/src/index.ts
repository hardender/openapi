import {
  printMembers,
  printType,
  record,
  NEVER,
  STRING,
  type TypeNode,
} from "./ast.ts";
import { UnsupportedSchemaError } from "./errors.ts";
import { HTTP_METHODS_32, Transformer } from "./transform.ts";

export { UnsupportedSchemaError } from "./errors.ts";

/** A fixed Path Item method (lowercase), or an OpenAPI 3.2 `additionalOperations` method as written. */
export type HttpMethod = (typeof HTTP_METHODS_32)[number] | (string & {});

export interface GenerateOptions {
  /** Sort paths, properties, responses and parameters. Defaults to `false`. */
  readonly alphabetize?: boolean;
  /** Emit root declarations as `type` aliases instead of interfaces. Defaults to `false`. */
  readonly exportType?: boolean;
  /** Treat objects without `additionalProperties` as open records. Defaults to `false`. */
  readonly additionalProperties?: boolean;
  /** Mark properties with a `default` as present in responses. Defaults to `true`. */
  readonly defaultNonNullable?: boolean;
  /** Use `Record<string, unknown>` instead of `Record<string, never>` for empty objects. Defaults to `false`. */
  readonly emptyObjectsUnknown?: boolean;
  /** Indentation of the generated source. Defaults to four spaces. */
  readonly indent?: string;
}

export interface OperationSummary {
  readonly operationId: string;
  readonly method: HttpMethod;
  readonly path: string;
}

type JsonObject = Record<string, unknown>;

const ROOTS = ["paths", "webhooks", "components", "$defs"] as const;

function isObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function assertDocument(document: unknown): asserts document is JsonObject {
  if (!isObject(document)) {
    throw new UnsupportedSchemaError(
      "Expected an OpenAPI document object",
      "#",
    );
  }
  if (
    typeof document.openapi !== "string" ||
    !/^3\.[012]\./.test(document.openapi)
  ) {
    throw new UnsupportedSchemaError(
      `Only OpenAPI 3.0, 3.1 and 3.2 documents are supported, received ${JSON.stringify(document.openapi)}`,
      "#/openapi",
    );
  }
}

function isOpenApi32(document: JsonObject): boolean {
  return /^3\.2\./.test(String(document.openapi));
}

/**
 * Generates TypeScript declarations (`paths`, `webhooks`, `components`, `$defs` and
 * `operations`) from an OpenAPI 3.0, 3.1 or 3.2 document. For 3.0 and 3.1 the output
 * matches openapi-typescript 7, so code written against those types keeps working; only
 * recursive schemas that would not compile there are moved into a type alias.
 */
export function generateTypes(
  document: unknown,
  options: GenerateOptions = {},
): string {
  assertDocument(document);
  const unit = options.indent ?? "    ";
  const transformer = new Transformer(document, {
    alphabetize: options.alphabetize ?? false,
    additionalProperties: options.additionalProperties ?? false,
    defaultNonNullable: options.defaultNonNullable ?? true,
    emptyObjectsUnknown: options.emptyObjectsUnknown ?? false,
    openapi32: isOpenApi32(document),
  });
  const empty = (name: string) =>
    `export type ${name} = ${printType(record(STRING, NEVER), "", unit)};`;
  const declare = (name: string, type: TypeNode): string => {
    if (type.kind !== "object" || type.members.length === 0) return empty(name);
    return options.exportType
      ? `export type ${name} = ${printType(type, "", unit)};`
      : `export interface ${name} {\n${printMembers(type.members, unit, unit)}\n}`;
  };
  const statements: string[] = [];
  for (const root of ROOTS) {
    const value =
      root === "components" ? (document[root] ?? {}) : document[root];
    if (!isObject(value)) {
      statements.push(empty(root));
      continue;
    }
    switch (root) {
      case "paths":
      case "webhooks":
        statements.push(
          declare(
            root,
            root === "paths"
              ? transformer.paths(value)
              : transformer.webhooks(value),
          ),
        );
        break;
      case "components":
        statements.push(declare(root, transformer.components(value)));
        break;
      case "$defs":
        statements.push(declare(root, transformer.schema(value, ["$defs"])));
        break;
    }
  }
  const operations = transformer.operationMembers;
  if (operations && operations.length > 0) {
    statements.push(
      `export interface operations {\n${printMembers(operations, unit, unit)}\n}`,
    );
  }
  statements.push(
    ...transformer.recursiveAliases.map(
      ({ name, type }) => `type ${name} = ${printType(type, "", unit)};`,
    ),
    ...transformer.footerHelpers,
  );
  if (!operations || operations.length === 0)
    statements.push(empty("operations"));
  return `${statements.join("\n")}\n`;
}

/**
 * Lists every operation that has an `operationId`, in document order. Fixed methods are
 * lowercase; OpenAPI 3.2 `additionalOperations` methods keep their capitalization.
 */
export function listOperations(document: unknown): OperationSummary[] {
  assertDocument(document);
  const operations: OperationSummary[] = [];
  const paths = isObject(document.paths) ? document.paths : {};
  const openapi32 = isOpenApi32(document);
  for (const [path, item] of Object.entries(paths)) {
    if (!isObject(item)) continue;
    const entries: [string, unknown][] = HTTP_METHODS_32.filter(
      (method) => openapi32 || method !== "query",
    ).map((method) => [method, item[method]]);
    if (openapi32 && isObject(item.additionalOperations)) {
      entries.push(...Object.entries(item.additionalOperations));
    }
    for (const [method, operation] of entries) {
      if (isObject(operation) && typeof operation.operationId === "string") {
        operations.push({ operationId: operation.operationId, method, path });
      }
    }
  }
  return operations;
}
