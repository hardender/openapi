import type { StandardJSONSchemaV1 } from "./standard.ts";

export type { StandardJSONSchemaV1 } from "./standard.ts";

export type JsonSchema = Record<string, unknown>;

/** A Standard JSON Schema validator (for example a Zod 4 schema) or a plain JSON Schema object. */
export type SchemaSource = StandardJSONSchemaV1 | JsonSchema;

export type HttpMethod =
  "get" | "put" | "post" | "delete" | "options" | "head" | "patch" | "trace";

export type ParameterLocation = "path" | "query" | "header" | "cookie";

export type Extensions = Readonly<Record<`x-${string}`, unknown>>;

export interface ParameterDefinition {
  readonly name: string;
  readonly in: ParameterLocation;
  /** Path parameters are always required. Defaults to `false` for other locations. */
  readonly required?: boolean;
  /** Defaults to the schema's own `description`. */
  readonly description?: string;
  readonly deprecated?: boolean;
  /** Query parameters that accept arrays default to `form` with `explode: true`. */
  readonly style?: string;
  readonly explode?: boolean;
  readonly schema: SchemaSource;
}

export interface MediaTypeDefinition {
  readonly schema: SchemaSource;
}

export interface RequestBodyDefinition {
  readonly description?: string;
  readonly required?: boolean;
  readonly content: Readonly<Record<string, MediaTypeDefinition>>;
}

export interface HeaderDefinition {
  readonly description?: string;
  readonly required?: boolean;
  readonly schema: SchemaSource;
}

export interface ResponseDefinition {
  readonly description: string;
  readonly headers?: Readonly<Record<string, HeaderDefinition>>;
  readonly content?: Readonly<Record<string, MediaTypeDefinition>>;
}

export interface OperationDefinition {
  readonly operationId: string;
  readonly method: HttpMethod | Uppercase<HttpMethod>;
  readonly path: string;
  readonly summary?: string;
  readonly description?: string;
  readonly tags?: readonly string[];
  readonly deprecated?: boolean;
  /** Security requirements. An empty array marks the operation as public. */
  readonly security?: readonly Readonly<Record<string, readonly string[]>>[];
  readonly parameters?: readonly ParameterDefinition[];
  readonly requestBody?: RequestBodyDefinition;
  readonly responses: Readonly<Record<string | number, ResponseDefinition>>;
  readonly extensions?: Extensions;
}

export interface TagObject {
  readonly name: string;
  readonly description?: string;
}

export interface DocumentOptions {
  readonly info: Readonly<
    { title: string; version: string } & Record<string, unknown>
  >;
  readonly operations: readonly OperationDefinition[];
  /** Document-level `x-` fields, written right after `info`. */
  readonly extensions?: Extensions;
  readonly servers?: readonly Readonly<Record<string, unknown>>[];
  /** Defaults to the sorted, unique tags of the operations. Pass an array to control them. */
  readonly tags?: readonly TagObject[];
  /** Components such as `securitySchemes`. Hoisted schema definitions are added to `schemas`. */
  readonly components?: Readonly<Record<string, unknown>>;
  /** Passed to Standard JSON Schema converters, for example `{ unrepresentable: "any" }` for Zod. */
  readonly libraryOptions?: Readonly<Record<string, unknown>>;
  /**
   * Names hoisted `$defs` entries. Receives the original key and a running index. By default
   * the original key is kept, identical definitions share one component and conflicting ones
   * get a numeric suffix.
   */
  readonly definitionName?: (name: string, index: number) => string;
}

export class OpenApiExportError extends Error {
  public constructor(message: string) {
    super(message);
    this.name = "OpenApiExportError";
  }
}

const HTTP_METHODS = new Set<string>([
  "get",
  "put",
  "post",
  "delete",
  "options",
  "head",
  "patch",
  "trace",
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isStandardJsonSchema(value: unknown): value is StandardJSONSchemaV1 {
  return isRecord(value) && "~standard" in value;
}

/**
 * Converts a Standard JSON Schema validator or a plain JSON Schema object to a fresh
 * draft 2020-12 JSON Schema. `io` picks the input (request) or output (response) shape.
 */
export function toJsonSchema(
  schema: SchemaSource,
  io: "input" | "output",
  libraryOptions?: Readonly<Record<string, unknown>>,
): JsonSchema {
  let result: JsonSchema;
  if (isStandardJsonSchema(schema)) {
    const converter = schema["~standard"].jsonSchema;
    if (!converter || typeof converter[io] !== "function") {
      throw new OpenApiExportError(
        `The ${schema["~standard"].vendor} schema does not implement Standard JSON Schema`,
      );
    }
    result = structuredClone(
      converter[io]({
        target: "draft-2020-12",
        ...(libraryOptions ? { libraryOptions: { ...libraryOptions } } : {}),
      }),
    );
  } else if (isRecord(schema)) {
    result = structuredClone(schema);
  } else {
    throw new OpenApiExportError(
      "Expected a Standard JSON Schema validator or a JSON Schema object",
    );
  }
  delete result.$schema;
  return result;
}

function acceptsArray(schema: JsonSchema): boolean {
  if (schema.type === "array") return true;
  return [schema.anyOf, schema.oneOf].some(
    (variants) =>
      Array.isArray(variants) &&
      variants.some((variant) => isRecord(variant) && acceptsArray(variant)),
  );
}

function rewriteReferences(
  value: unknown,
  references: ReadonlyMap<string, string>,
): void {
  if (!value || typeof value !== "object") return;
  if (Array.isArray(value)) {
    for (const item of value) rewriteReferences(item, references);
    return;
  }
  const object = value as Record<string, unknown>;
  if (typeof object.$ref === "string") {
    const name = /^#\/\$defs\/([^/]+)$/.exec(object.$ref)?.[1];
    const replacement = name ? references.get(name) : undefined;
    if (replacement) object.$ref = `#/components/schemas/${replacement}`;
  }
  for (const child of Object.values(object))
    rewriteReferences(child, references);
}

function hoistDefinitions(
  value: unknown,
  schemas: Record<string, JsonSchema>,
  counter: { value: number },
  nameOf: (name: string, index: number, definition: unknown) => string,
): void {
  if (!value || typeof value !== "object") return;
  if (Array.isArray(value)) {
    for (const item of value) hoistDefinitions(item, schemas, counter, nameOf);
    return;
  }
  const object = value as Record<string, unknown>;
  const definitions = object.$defs;
  if (isRecord(definitions)) {
    const references = new Map<string, string>();
    for (const [name, definition] of Object.entries(definitions)) {
      references.set(name, nameOf(name, counter.value++, definition));
    }
    delete object.$defs;
    rewriteReferences(object, references);
    for (const [name, definition] of Object.entries(definitions)) {
      const hoisted = references.get(name)!;
      rewriteReferences(definition, references);
      hoistDefinitions(definition, schemas, counter, nameOf);
      schemas[hoisted] = definition as JsonSchema;
    }
  }
  for (const child of Object.values(object))
    hoistDefinitions(child, schemas, counter, nameOf);
}

function reusableName(): (
  name: string,
  index: number,
  definition: unknown,
) => string {
  const assigned = new Map<string, Map<string, string>>();
  const used = new Set<string>();
  return (name, _index, definition) => {
    const fingerprint = JSON.stringify(definition);
    const byContent = assigned.get(name) ?? new Map<string, string>();
    assigned.set(name, byContent);
    const existing = byContent.get(fingerprint);
    if (existing) return existing;
    let candidate = name;
    for (let suffix = 2; used.has(candidate); suffix++)
      candidate = `${name}${suffix}`;
    used.add(candidate);
    byContent.set(fingerprint, candidate);
    return candidate;
  };
}

function parameterDocument(
  parameter: ParameterDefinition,
  libraryOptions: DocumentOptions["libraryOptions"],
): JsonSchema {
  const schema = toJsonSchema(parameter.schema, "input", libraryOptions);
  const description =
    parameter.description ??
    (typeof schema.description === "string" ? schema.description : undefined);
  const arrayStyle =
    parameter.in === "query" &&
    parameter.style === undefined &&
    parameter.explode === undefined &&
    acceptsArray(schema)
      ? { style: "form", explode: true }
      : {};
  return {
    name: parameter.name,
    in: parameter.in,
    required: parameter.in === "path" || parameter.required === true,
    ...(description ? { description } : {}),
    ...(parameter.deprecated ? { deprecated: true } : {}),
    ...(parameter.style === undefined ? {} : { style: parameter.style }),
    ...(parameter.explode === undefined ? {} : { explode: parameter.explode }),
    ...arrayStyle,
    schema,
  };
}

function contentDocument(
  content: Readonly<Record<string, MediaTypeDefinition>>,
  io: "input" | "output",
  libraryOptions: DocumentOptions["libraryOptions"],
): JsonSchema {
  return Object.fromEntries(
    Object.entries(content).map(([mediaType, media]) => [
      mediaType,
      { schema: toJsonSchema(media.schema, io, libraryOptions) },
    ]),
  );
}

function responseDocument(
  response: ResponseDefinition,
  libraryOptions: DocumentOptions["libraryOptions"],
): JsonSchema {
  const headers = response.headers
    ? Object.fromEntries(
        Object.entries(response.headers).map(([name, header]) => [
          name,
          {
            ...(header.description === undefined
              ? {}
              : { description: header.description }),
            ...(header.required ? { required: true } : {}),
            schema: toJsonSchema(header.schema, "output", libraryOptions),
          },
        ]),
      )
    : undefined;
  return {
    description: response.description,
    ...(headers ? { headers } : {}),
    ...(response.content
      ? { content: contentDocument(response.content, "output", libraryOptions) }
      : {}),
  };
}

function operationDocument(
  operation: OperationDefinition,
  libraryOptions: DocumentOptions["libraryOptions"],
): JsonSchema {
  const parameters = (operation.parameters ?? []).map((parameter) =>
    parameterDocument(parameter, libraryOptions),
  );
  const responses = Object.fromEntries(
    Object.entries(operation.responses).map(([status, response]) => [
      status,
      responseDocument(response, libraryOptions),
    ]),
  );
  const body = operation.requestBody;
  return {
    operationId: operation.operationId,
    ...(operation.summary === undefined ? {} : { summary: operation.summary }),
    ...(operation.description === undefined
      ? {}
      : { description: operation.description }),
    ...(operation.tags ? { tags: [...operation.tags] } : {}),
    ...(operation.deprecated ? { deprecated: true } : {}),
    ...(operation.security
      ? { security: structuredClone(operation.security) }
      : {}),
    ...(parameters.length > 0 ? { parameters } : {}),
    ...(body
      ? {
          requestBody: {
            ...(body.description === undefined
              ? {}
              : { description: body.description }),
            ...(body.required === undefined ? {} : { required: body.required }),
            content: contentDocument(body.content, "input", libraryOptions),
          },
        }
      : {}),
    responses,
    ...structuredClone(operation.extensions ?? {}),
  };
}

function validateOperations(operations: readonly OperationDefinition[]): void {
  const ids = new Set<string>();
  const keys = new Set<string>();
  for (const operation of operations) {
    const method = operation.method.toLowerCase();
    if (!HTTP_METHODS.has(method)) {
      throw new OpenApiExportError(
        `${operation.operationId} uses an unknown method ${operation.method}`,
      );
    }
    if (!operation.path.startsWith("/")) {
      throw new OpenApiExportError(
        `${operation.operationId} path must start with "/": ${operation.path}`,
      );
    }
    if (ids.has(operation.operationId)) {
      throw new OpenApiExportError(
        `Duplicate operationId ${operation.operationId}`,
      );
    }
    const key = `${method} ${operation.path}`;
    if (keys.has(key))
      throw new OpenApiExportError(`Duplicate operation ${key.toUpperCase()}`);
    ids.add(operation.operationId);
    keys.add(key);
    const pathNames = [...operation.path.matchAll(/\{([^}]+)\}/g)]
      .map((match) => match[1])
      .sort();
    const declared = (operation.parameters ?? [])
      .filter((parameter) => parameter.in === "path")
      .map((parameter) => parameter.name)
      .sort();
    if (pathNames.join("\0") !== declared.join("\0")) {
      throw new OpenApiExportError(
        `${operation.operationId} path parameters (${pathNames.join(", ")}) and declared path parameters (${declared.join(", ")}) differ`,
      );
    }
  }
}

/**
 * Builds an OpenAPI 3.1 document. Operation paths keep the order in which operations
 * are given, and nested `$defs` from every schema are hoisted into `components.schemas`.
 */
export function createDocument(options: DocumentOptions): JsonSchema {
  validateOperations(options.operations);
  const paths: Record<string, JsonSchema> = {};
  for (const operation of options.operations) {
    const item = paths[operation.path] ?? {};
    item[operation.method.toLowerCase()] = operationDocument(
      operation,
      options.libraryOptions,
    );
    paths[operation.path] = item;
  }
  const tags =
    options.tags?.map((tag) => ({ ...tag })) ??
    [
      ...new Set(
        options.operations.flatMap((operation) => operation.tags ?? []),
      ),
    ]
      .sort()
      .map((name) => ({ name }));
  const components: Record<string, unknown> | undefined = options.components
    ? structuredClone({ ...options.components })
    : undefined;
  const document: JsonSchema = {
    openapi: "3.1.0",
    info: structuredClone({ ...options.info }),
    ...structuredClone(options.extensions ?? {}),
    ...(options.servers
      ? { servers: structuredClone([...options.servers]) }
      : {}),
    ...(tags.length > 0 ? { tags } : {}),
    paths,
    ...(components ? { components } : {}),
  };
  const hoisted: Record<string, JsonSchema> = {};
  const custom = options.definitionName;
  const nameOf = custom
    ? (name: string, index: number) => custom(name, index)
    : reusableName();
  hoistDefinitions(document.paths, hoisted, { value: 0 }, nameOf);
  if (Object.keys(hoisted).length > 0) {
    const target = (components ?? {}) as Record<string, unknown>;
    const existing = isRecord(target.schemas) ? target.schemas : {};
    for (const name of Object.keys(hoisted)) {
      if (name in existing)
        throw new OpenApiExportError(
          `Hoisted schema ${name} collides with an existing component`,
        );
    }
    target.schemas = { ...existing, ...hoisted };
    if (!components) document.components = target;
  }
  return document;
}
