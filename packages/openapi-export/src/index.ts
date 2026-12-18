import type { StandardJSONSchemaV1 } from "./standard.ts";

export type { StandardJSONSchemaV1 } from "./standard.ts";

export type JsonSchema = Record<string, unknown>;

/** A Standard JSON Schema validator (for example a Zod 4 schema) or a plain JSON Schema object. */
export type SchemaSource = StandardJSONSchemaV1 | JsonSchema;

/** An OpenAPI 3.0, 3.1 or 3.2 version string, for example `"3.2.1"`. */
export type OpenApiVersion =
  `3.0.${number}` | `3.1.${number}` | `3.2.${number}`;

export const DEFAULT_OPENAPI_VERSION = "3.2.1";

export type HttpMethod =
  | "get"
  | "put"
  | "post"
  | "delete"
  | "options"
  | "head"
  | "patch"
  | "trace"
  | "query";

export type ParameterLocation =
  "path" | "query" | "querystring" | "header" | "cookie";

export type Extensions = Readonly<Record<`x-${string}`, unknown>>;

interface ParameterBase {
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
}

/**
 * A parameter described by a `schema`, or by `content` with exactly one media type.
 * `in: "querystring"` (OpenAPI 3.2) must use `content`.
 */
export type ParameterDefinition = ParameterBase &
  (
    | { readonly schema: SchemaSource; readonly content?: never }
    | {
        readonly content: Readonly<Record<string, MediaTypeDefinition>>;
        readonly schema?: never;
      }
  );

export interface MediaTypeDefinition {
  readonly schema?: SchemaSource;
  /** OpenAPI 3.2: the schema of each item of a sequential media type such as `application/jsonl`. */
  readonly itemSchema?: SchemaSource;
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
  /** OpenAPI 3.2. */
  readonly summary?: string;
  readonly description: string;
  readonly headers?: Readonly<Record<string, HeaderDefinition>>;
  readonly content?: Readonly<Record<string, MediaTypeDefinition>>;
}

export interface OperationDefinition {
  readonly operationId: string;
  /**
   * A fixed Path Item method in any case, or (OpenAPI 3.2) any other HTTP method token,
   * written to `additionalOperations` with the given capitalization.
   */
  readonly method: HttpMethod | Uppercase<HttpMethod> | (string & {});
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
  /** OpenAPI 3.2. */
  readonly summary?: string;
  readonly description?: string;
  readonly externalDocs?: Readonly<{ url: string; description?: string }>;
  /** OpenAPI 3.2: the name of the parent tag. */
  readonly parent?: string;
  /** OpenAPI 3.2: for example `nav`, `badge` or `audience`. */
  readonly kind?: string;
}

export interface DocumentOptions {
  /** Defaults to `DEFAULT_OPENAPI_VERSION` (`"3.2.1"`). */
  readonly openapi?: OpenApiVersion;
  /** OpenAPI 3.2: the document's own URI, written as `$self`. */
  readonly self?: string;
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
  "query",
]);

const METHOD_TOKEN = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;

type Family = "3.0" | "3.1" | "3.2";

type SchemaTarget = "draft-2020-12" | "openapi-3.0";

interface Context {
  readonly family: Family;
  readonly target: SchemaTarget;
  readonly libraryOptions: DocumentOptions["libraryOptions"];
}

function familyOf(version: string): Family {
  const match = /^3\.(0|1|2)\.\d+$/.exec(version);
  if (!match) {
    throw new OpenApiExportError(
      `Unsupported OpenAPI version ${version}; use 3.0.x, 3.1.x or 3.2.x`,
    );
  }
  return `3.${match[1]}` as Family;
}

function requires32(context: Context, feature: string): void {
  if (context.family !== "3.2") {
    throw new OpenApiExportError(
      `${feature} requires OpenAPI 3.2 (the document targets ${context.family})`,
    );
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isStandardJsonSchema(value: unknown): value is StandardJSONSchemaV1 {
  return isRecord(value) && "~standard" in value;
}

/**
 * Converts a Standard JSON Schema validator or a plain JSON Schema object to a fresh
 * JSON Schema. `io` picks the input (request) or output (response) shape and `target`
 * is `draft-2020-12` (OpenAPI 3.1 and 3.2) or `openapi-3.0`. Plain objects are copied as is.
 */
export function toJsonSchema(
  schema: SchemaSource,
  io: "input" | "output",
  libraryOptions?: Readonly<Record<string, unknown>>,
  target: SchemaTarget = "draft-2020-12",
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
        target,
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

const SCHEMA_MAPS = new Set([
  "properties",
  "patternProperties",
  "dependentSchemas",
  "$defs",
  "definitions",
]);

function definitionsKey(target: SchemaTarget): "$defs" | "definitions" {
  return target === "openapi-3.0" ? "definitions" : "$defs";
}

function rewriteReferences(
  value: unknown,
  key: "$defs" | "definitions",
  references: ReadonlyMap<string, string>,
): void {
  if (!value || typeof value !== "object") return;
  if (Array.isArray(value)) {
    for (const item of value) rewriteReferences(item, key, references);
    return;
  }
  const object = value as Record<string, unknown>;
  const prefix = `#/${key}/`;
  if (typeof object.$ref === "string" && object.$ref.startsWith(prefix)) {
    const replacement = references.get(object.$ref.slice(prefix.length));
    if (replacement) object.$ref = `#/components/schemas/${replacement}`;
  }
  for (const child of Object.values(object))
    rewriteReferences(child, key, references);
}

function hoistDefinitions(
  value: unknown,
  key: "$defs" | "definitions",
  schemas: Record<string, JsonSchema>,
  counter: { value: number },
  nameOf: (name: string, index: number, definition: unknown) => string,
  isMap = false,
): void {
  if (!value || typeof value !== "object") return;
  if (Array.isArray(value)) {
    for (const item of value)
      hoistDefinitions(item, key, schemas, counter, nameOf);
    return;
  }
  const object = value as Record<string, unknown>;
  const definitions = isMap ? undefined : object[key];
  if (isRecord(definitions)) {
    const references = new Map<string, string>();
    for (const [name, definition] of Object.entries(definitions)) {
      references.set(name, nameOf(name, counter.value++, definition));
    }
    delete object[key];
    rewriteReferences(object, key, references);
    for (const [name, definition] of Object.entries(definitions)) {
      const hoisted = references.get(name)!;
      rewriteReferences(definition, key, references);
      hoistDefinitions(definition, key, schemas, counter, nameOf);
      schemas[hoisted] = definition as JsonSchema;
    }
  }
  for (const [name, child] of Object.entries(object)) {
    hoistDefinitions(
      child,
      key,
      schemas,
      counter,
      nameOf,
      !isMap && SCHEMA_MAPS.has(name),
    );
  }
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

function schemaOf(
  source: SchemaSource,
  io: "input" | "output",
  context: Context,
): JsonSchema {
  return toJsonSchema(source, io, context.libraryOptions, context.target);
}

function parameterDocument(
  parameter: ParameterDefinition,
  context: Context,
): JsonSchema {
  if (parameter.in === "querystring") requires32(context, 'in: "querystring"');
  const schema =
    parameter.schema === undefined
      ? undefined
      : schemaOf(parameter.schema, "input", context);
  const description =
    parameter.description ??
    (typeof schema?.description === "string" ? schema.description : undefined);
  const arrayStyle =
    schema &&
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
    ...(schema
      ? { schema }
      : { content: contentDocument(parameter.content!, "input", context) }),
  };
}

function contentDocument(
  content: Readonly<Record<string, MediaTypeDefinition>>,
  io: "input" | "output",
  context: Context,
): JsonSchema {
  return Object.fromEntries(
    Object.entries(content).map(([mediaType, media]) => {
      if (media.schema === undefined && media.itemSchema === undefined) {
        throw new OpenApiExportError(
          `Media type ${mediaType} needs a schema or an itemSchema`,
        );
      }
      if (media.itemSchema !== undefined) requires32(context, "itemSchema");
      return [
        mediaType,
        {
          ...(media.schema === undefined
            ? {}
            : { schema: schemaOf(media.schema, io, context) }),
          ...(media.itemSchema === undefined
            ? {}
            : { itemSchema: schemaOf(media.itemSchema, io, context) }),
        },
      ];
    }),
  );
}

function responseDocument(
  response: ResponseDefinition,
  context: Context,
): JsonSchema {
  if (response.summary !== undefined) requires32(context, "Response summary");
  const headers = response.headers
    ? Object.fromEntries(
        Object.entries(response.headers).map(([name, header]) => [
          name,
          {
            ...(header.description === undefined
              ? {}
              : { description: header.description }),
            ...(header.required ? { required: true } : {}),
            schema: schemaOf(header.schema, "output", context),
          },
        ]),
      )
    : undefined;
  return {
    ...(response.summary === undefined ? {} : { summary: response.summary }),
    description: response.description,
    ...(headers ? { headers } : {}),
    ...(response.content
      ? { content: contentDocument(response.content, "output", context) }
      : {}),
  };
}

function operationDocument(
  operation: OperationDefinition,
  context: Context,
): JsonSchema {
  const parameters = (operation.parameters ?? []).map((parameter) =>
    parameterDocument(parameter, context),
  );
  const responses = Object.fromEntries(
    Object.entries(operation.responses).map(([status, response]) => [
      status,
      responseDocument(response, context),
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
            content: contentDocument(body.content, "input", context),
          },
        }
      : {}),
    responses,
    ...structuredClone(operation.extensions ?? {}),
  };
}

/** The Path Item field for a method, or `undefined` for an `additionalOperations` method. */
function fixedMethod(method: string): string | undefined {
  const lower = method.toLowerCase();
  return HTTP_METHODS.has(lower) ? lower : undefined;
}

function validateParameters(operation: OperationDefinition): void {
  const parameters = operation.parameters ?? [];
  for (const parameter of parameters) {
    const hasSchema = parameter.schema !== undefined;
    const hasContent = parameter.content !== undefined;
    if (hasSchema === hasContent) {
      throw new OpenApiExportError(
        `${operation.operationId} parameter ${parameter.name} needs either a schema or content`,
      );
    }
    if (hasContent && Object.keys(parameter.content!).length !== 1) {
      throw new OpenApiExportError(
        `${operation.operationId} parameter ${parameter.name} content must have exactly one media type`,
      );
    }
    if (parameter.in === "querystring" && !hasContent) {
      throw new OpenApiExportError(
        `${operation.operationId} querystring parameter ${parameter.name} must use content`,
      );
    }
  }
  const querystrings = parameters.filter((p) => p.in === "querystring").length;
  if (querystrings > 1) {
    throw new OpenApiExportError(
      `${operation.operationId} has more than one querystring parameter`,
    );
  }
  if (querystrings === 1 && parameters.some((p) => p.in === "query")) {
    throw new OpenApiExportError(
      `${operation.operationId} cannot combine querystring and query parameters`,
    );
  }
}

function validateOperations(
  operations: readonly OperationDefinition[],
  context: Context,
): void {
  const ids = new Set<string>();
  const keys = new Set<string>();
  for (const operation of operations) {
    const fixed = fixedMethod(operation.method);
    if (fixed === "query") requires32(context, "The QUERY method");
    if (!fixed) {
      if (!METHOD_TOKEN.test(operation.method)) {
        throw new OpenApiExportError(
          `${operation.operationId} uses an invalid method ${operation.method}`,
        );
      }
      requires32(
        context,
        `The ${operation.method} method (additionalOperations)`,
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
    const key = `${fixed ?? operation.method} ${operation.path}`;
    if (keys.has(key))
      throw new OpenApiExportError(`Duplicate operation ${key.toUpperCase()}`);
    ids.add(operation.operationId);
    keys.add(key);
    validateParameters(operation);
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

function tagDocument(tag: TagObject, context: Context): JsonSchema {
  for (const field of ["summary", "parent", "kind"] as const) {
    if (tag[field] !== undefined) requires32(context, `Tag ${field}`);
  }
  return structuredClone({ ...tag });
}

/**
 * Builds an OpenAPI 3.0, 3.1 or 3.2 document (3.2.1 by default). Operation paths keep the
 * order in which operations are given, and nested schema definitions are hoisted into
 * `components.schemas`.
 */
export function createDocument(options: DocumentOptions): JsonSchema {
  const version = options.openapi ?? DEFAULT_OPENAPI_VERSION;
  const family = familyOf(version);
  const context: Context = {
    family,
    target: family === "3.0" ? "openapi-3.0" : "draft-2020-12",
    libraryOptions: options.libraryOptions,
  };
  if (options.self !== undefined) requires32(context, "$self");
  validateOperations(options.operations, context);
  const paths: Record<string, JsonSchema> = {};
  for (const operation of options.operations) {
    const item = paths[operation.path] ?? {};
    const document = operationDocument(operation, context);
    const fixed = fixedMethod(operation.method);
    if (fixed) {
      item[fixed] = document;
    } else {
      const additional = isRecord(item.additionalOperations)
        ? item.additionalOperations
        : {};
      additional[operation.method] = document;
      item.additionalOperations = additional;
    }
    paths[operation.path] = item;
  }
  const tags =
    options.tags?.map((tag) => tagDocument(tag, context)) ??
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
    openapi: version,
    ...(options.self === undefined ? {} : { $self: options.self }),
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
  hoistDefinitions(
    document.paths,
    definitionsKey(context.target),
    hoisted,
    { value: 0 },
    nameOf,
  );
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
