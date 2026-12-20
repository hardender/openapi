import {
  BOOLEAN,
  NEVER,
  NULL,
  NUMBER,
  STRING,
  UNKNOWN,
  array,
  eagerReferences,
  indexSignature,
  indexedAccess,
  intersection,
  isPrimitive,
  literal,
  nullable,
  object,
  property,
  record,
  reference,
  renameEagerReferences,
  union,
  type Member,
  type TypeNode,
} from "./ast.ts";
import { UnsupportedSchemaError } from "./errors.ts";
import { documentationComment } from "./jsdoc.ts";

type JsonObject = Record<string, unknown>;
type Path = readonly string[];

export interface TransformOptions {
  readonly alphabetize: boolean;
  readonly additionalProperties: boolean;
  readonly defaultNonNullable: boolean;
  readonly emptyObjectsUnknown: boolean;
  /** The document is OpenAPI 3.2: emit `query`, `additionalOperations`, `querystring` and `mediaTypes`. */
  readonly openapi32: boolean;
}

export const HTTP_METHODS = [
  "get",
  "put",
  "post",
  "delete",
  "options",
  "head",
  "patch",
  "trace",
] as const;

const PARAMETER_LOCATIONS = ["query", "header", "path", "cookie"] as const;
export const HTTP_METHODS_32 = [...HTTP_METHODS, "query"] as const;
const SCHEMA_TYPES = new Set([
  "null",
  "string",
  "number",
  "integer",
  "boolean",
  "array",
  "object",
]);
const UNSUPPORTED_KEYWORDS = [
  "discriminator",
  "$dynamicRef",
  "$recursiveRef",
] as const;
const COMPONENT_KINDS = [
  "schemas",
  "responses",
  "parameters",
  "requestBodies",
  "headers",
  "pathItems",
] as const;
const COMPONENT_KINDS_32 = [...COMPONENT_KINDS, "mediaTypes"] as const;

function isObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function escapePointer(segment: string): string {
  return segment.replace(/~/g, "~0").replace(/\//g, "~1");
}

function unescapePointer(segment: string): string {
  return segment.replace(/~1/g, "/").replace(/~0/g, "~");
}

function pointerText(path: Path): string {
  return `#/${path.map(escapePointer).join("/")}`;
}

function parseLocalRef(ref: unknown, path: Path): string[] {
  if (typeof ref !== "string" || !ref.startsWith("#/")) {
    throw new UnsupportedSchemaError(
      `Only local references are supported, received ${JSON.stringify(ref)}`,
      pointerText(path),
    );
  }
  return ref.slice(2).split("/").map(unescapePointer);
}

export interface TypeAlias {
  readonly name: string;
  readonly type: TypeNode;
}

export class Transformer {
  private readonly document: JsonObject;
  private readonly options: TransformOptions;
  private operations: Member[] | undefined;
  private readonly helpers: string[] = [];
  private readonly aliases: TypeAlias[] = [];

  public constructor(document: JsonObject, options: TransformOptions) {
    this.document = document;
    this.options = options;
  }

  public get operationMembers(): readonly Member[] | undefined {
    return this.operations;
  }

  public get footerHelpers(): readonly string[] {
    return this.helpers;
  }

  public get recursiveAliases(): readonly TypeAlias[] {
    return this.aliases;
  }

  private entries(value: unknown): [string, unknown][] {
    const entries = Object.entries(isObject(value) ? value : {});
    if (this.options.alphabetize) {
      entries.sort(([left], [right]) =>
        left.localeCompare(right, "en-us", { numeric: true }),
      );
    }
    return entries;
  }

  public resolve(
    ref: string,
    path: Path,
    visited: readonly string[] = [],
  ): unknown {
    let node: unknown = this.document;
    for (const key of parseLocalRef(ref, path)) {
      if (node && typeof node === "object" && (node as JsonObject)[key]) {
        node = (node as JsonObject)[key];
      } else {
        throw new UnsupportedSchemaError(
          `Could not resolve reference ${ref}`,
          pointerText(path),
        );
      }
    }
    if (isObject(node) && typeof node.$ref === "string") {
      if (visited.includes(node.$ref)) {
        throw new UnsupportedSchemaError(
          `Circular reference ${ref}`,
          pointerText(path),
        );
      }
      return this.resolve(node.$ref, path, [...visited, node.$ref]);
    }
    return node;
  }

  public ref(
    ref: unknown,
    path: Path,
    resolvedParameter?: JsonObject,
  ): TypeNode {
    const pointer = parseLocalRef(ref, path);
    this.resolve(String(ref), path);
    const [root, ...rest] = pointer;
    if (root === undefined) {
      throw new UnsupportedSchemaError(
        `Invalid reference ${String(ref)}`,
        pointerText(path),
      );
    }
    const leading = rest.slice(0, 2);
    const trailing = rest.slice(2);
    const segments = [...leading];
    trailing.forEach((segment, index) => {
      if (segment === "properties") return;
      if (resolvedParameter && index === trailing.length - 1) {
        segments.push(
          String(resolvedParameter.in),
          String(resolvedParameter.name),
        );
        return;
      }
      segments.push(segment);
    });
    return reference(indexedAccess(root, segments));
  }

  private checkSchema(schema: JsonObject, path: Path): void {
    for (const keyword of UNSUPPORTED_KEYWORDS) {
      if (keyword in schema) {
        throw new UnsupportedSchemaError(
          `The "${keyword}" keyword is not supported`,
          pointerText(path),
        );
      }
    }
    const types = Array.isArray(schema.type)
      ? schema.type
      : "type" in schema
        ? [schema.type]
        : [];
    for (const type of types) {
      if (type !== undefined && !SCHEMA_TYPES.has(String(type))) {
        throw new UnsupportedSchemaError(
          `Unknown schema type ${JSON.stringify(type)}`,
          pointerText(path),
        );
      }
    }
  }

  public schema(schema: unknown, path: Path): TypeNode {
    if (!schema) return NEVER;
    if (schema === true) return UNKNOWN;
    if (!isObject(schema)) {
      throw new UnsupportedSchemaError(
        `Expected a schema object, received ${Array.isArray(schema) ? "an array" : typeof schema}`,
        pointerText(path),
      );
    }
    this.checkSchema(schema, path);
    if ("$ref" in schema) return this.ref(schema.$ref, path);
    if (schema.const !== null && schema.const !== undefined)
      return literal(schema.const);
    if (
      Array.isArray(schema.enum) &&
      (!("type" in schema) || schema.type !== "object") &&
      !("properties" in schema) &&
      !("additionalProperties" in schema)
    ) {
      const members = schema.enum.map(literal);
      if (
        (Array.isArray(schema.type) && schema.type.includes("null")) ||
        schema.nullable
      ) {
        members.push(NULL);
      }
      return union(members);
    }

    let result: TypeNode | undefined;
    const core = this.coreType(schema, path);
    const allOf = this.allOf(schema.allOf, schema.required, path);
    if (core || allOf.length > 0) {
      const combined = allOf.length > 0 ? intersection(allOf) : undefined;
      result = intersection([
        ...(core ? [core] : []),
        ...(combined ? [combined] : []),
      ]);
    }
    const anyOf = this.variants(schema.anyOf, "anyOf", path);
    if (anyOf.length > 0)
      result = union([...(result ? [result] : []), ...anyOf]);
    const oneOfSource =
      schema.oneOf ||
      ("type" in schema && schema.type === "object" && schema.enum) ||
      [];
    const oneOf = this.variants(oneOfSource, "oneOf", path);
    if (oneOf.length > 0) {
      result = oneOf.every(isPrimitive)
        ? union([...(result ? [result] : []), ...oneOf])
        : intersection([...(result ? [result] : []), union(oneOf)]);
    }
    if (!result) {
      result =
        "type" in schema
          ? record(STRING, this.options.emptyObjectsUnknown ? UNKNOWN : NEVER)
          : UNKNOWN;
    }
    if (result !== UNKNOWN && schema.nullable) result = nullable(result);
    return result;
  }

  private variants(items: unknown, key: string, path: Path): TypeNode[] {
    if (!Array.isArray(items)) return [];
    return items.map((item, index) =>
      this.schema(item, [...path, key, String(index)]),
    );
  }

  private allOf(items: unknown, required: unknown, path: Path): TypeNode[] {
    if (!Array.isArray(items)) return [];
    const parentRequired = Array.isArray(required)
      ? (required as unknown[])
      : [];
    return items.map((item) => {
      if (isObject(item) && "$ref" in item) {
        let type = this.schema(item, path);
        const resolved = this.resolve(String(item.$ref), path);
        if (isObject(resolved) && "properties" in resolved) {
          const properties = isObject(resolved.properties)
            ? resolved.properties
            : {};
          const keys = parentRequired.filter(
            (key) => !!properties[String(key)],
          );
          if (keys.length > 0) {
            this.addHelper(
              "WithRequired",
              "type WithRequired<T, K extends keyof T> = T & {\n    [P in K]-?: T[P];\n};",
            );
            type = reference("WithRequired", [type, union(keys.map(literal))]);
          }
        }
        return type;
      }
      const itemRequired = [...parentRequired];
      if (isObject(item) && Array.isArray(item.required))
        itemRequired.push(...item.required);
      return this.schema(
        isObject(item) ? { ...item, required: itemRequired } : item,
        path,
      );
    });
  }

  private addHelper(name: string, declaration: string): void {
    const marker = `type ${name}<`;
    if (!this.helpers.some((helper) => helper.startsWith(marker)))
      this.helpers.push(declaration);
  }

  private coreType(schema: JsonObject, path: Path): TypeNode | undefined {
    if ("type" in schema && schema.type) {
      switch (schema.type) {
        case "null":
          return NULL;
        case "string":
          return STRING;
        case "number":
        case "integer":
          return NUMBER;
        case "boolean":
          return BOOLEAN;
        case "array":
          return this.arrayType(schema, path);
      }
      if (Array.isArray(schema.type)) {
        const types: TypeNode[] = [];
        const oneOf = Array.isArray(schema.oneOf) ? schema.oneOf : undefined;
        for (const type of schema.type) {
          if (
            oneOf &&
            ["boolean", "string", "number", "integer", "null"].includes(type) &&
            oneOf.find((option) => isObject(option) && option.type === type)
          ) {
            continue;
          }
          if (type === "null" || type === null) {
            types.push(NULL);
          } else {
            types.push(
              this.schema(
                oneOf
                  ? { ...schema, type, oneOf: undefined }
                  : { ...schema, type },
                path,
              ),
            );
          }
        }
        return union(types);
      }
    }
    return this.objectType(schema, path);
  }

  private arrayType(schema: JsonObject, path: Path): TypeNode {
    let item: TypeNode = UNKNOWN;
    if (schema.prefixItems || Array.isArray(schema.items)) {
      const prefix = (schema.prefixItems ?? schema.items) as unknown[];
      item = {
        kind: "tuple",
        elements: prefix.map((entry) => this.schema(entry, path)),
      };
    } else if (schema.items) {
      item =
        isObject(schema.items) && schema.items.type === "array"
          ? array(this.schema(schema.items, path))
          : this.schema(schema.items, path);
    }
    return item.kind === "tuple" || item.kind === "array" ? item : array(item);
  }

  private objectType(schema: JsonObject, path: Path): TypeNode | undefined {
    const members: Member[] = [];
    const properties = isObject(schema.properties)
      ? schema.properties
      : undefined;
    const hasProperties = !!properties && Object.keys(properties).length > 0;
    if (
      !hasProperties &&
      !schema.additionalProperties &&
      !schema.patternProperties &&
      !schema.$defs
    ) {
      return undefined;
    }
    const pointer = pointerText(path);
    const required = Array.isArray(schema.required)
      ? (schema.required as unknown[])
      : undefined;
    for (const [key, value] of this.entries(properties)) {
      if (
        (typeof value !== "object" && typeof value !== "boolean") ||
        Array.isArray(value)
      ) {
        throw new UnsupportedSchemaError(
          `Invalid property ${key}: expected a schema object or boolean`,
          pointer,
        );
      }
      const definition = isObject(value) ? value : {};
      const hasDefault =
        "default" in definition && definition.default !== undefined;
      const isRequired =
        !!required?.includes(key) ||
        (hasDefault &&
          this.options.defaultNonNullable &&
          !pointer.includes("parameters") &&
          !pointer.includes("requestBody") &&
          !pointer.includes("requestBodies"));
      const type =
        "$ref" in definition && definition.$ref
          ? this.ref(definition.$ref, path)
          : this.schema(value, [...path, key]);
      members.push(
        property(key, type, {
          optional: !isRequired,
          readonly: !!definition.readOnly,
          comment: documentationComment(value),
        }),
      );
    }
    if (isObject(schema.$defs) && Object.keys(schema.$defs).length > 0) {
      const definitions: Member[] = Object.entries(schema.$defs).map(
        ([key, value]) =>
          property(key, this.schema(value, [...path, "$defs", key]), {
            readonly: isObject(value) && !!value.readOnly,
            comment: documentationComment(value),
          }),
      );
      members.push(property("$defs", object(definitions)));
    }
    const additional = schema.additionalProperties;
    const explicitAdditional =
      isObject(additional) && Object.keys(additional).length > 0;
    const implicitAdditional =
      additional === true ||
      (isObject(additional) && Object.keys(additional).length === 0);
    const indexTypes: TypeNode[] = [];
    if (explicitAdditional) indexTypes.push(this.schema(additional, path));
    if (
      implicitAdditional ||
      (!additional && this.options.additionalProperties)
    ) {
      indexTypes.push(UNKNOWN);
    }
    for (const [, value] of this.entries(schema.patternProperties)) {
      indexTypes.push(this.schema(value, path));
    }
    if (indexTypes.length === 0)
      return members.length > 0 ? object(members) : undefined;
    return intersection([
      ...(members.length > 0 ? [object(members)] : []),
      object([indexSignature("key", union(indexTypes))]),
    ]);
  }

  public paths(paths: unknown): TypeNode {
    const members: Member[] = [];
    for (const [url, item] of this.entries(paths)) {
      if (!isObject(item)) continue;
      if ("$ref" in item) {
        members.push(
          property(url, this.ref(item.$ref, ["paths", url]), {
            comment: documentationComment(item),
          }),
        );
        continue;
      }
      members.push(property(url, this.pathItem(item, ["paths", url])));
    }
    return object(members);
  }

  public webhooks(webhooks: unknown): TypeNode {
    return object(
      this.entries(webhooks).map(([name, item]) =>
        property(
          name,
          this.pathItem(isObject(item) ? item : {}, ["webhooks", name]),
        ),
      ),
    );
  }

  public pathItem(item: JsonObject, path: Path): TypeNode {
    const pathParameters = Array.isArray(item.parameters)
      ? item.parameters
      : [];
    const members: Member[] = [
      ...this.parameters(pathParameters, [...path, "parameters"]),
    ];
    const methods = this.options.openapi32 ? HTTP_METHODS_32 : HTTP_METHODS;
    for (const method of methods) {
      const operation = item[method];
      members.push(
        isObject(operation)
          ? this.operationMember(method, operation, pathParameters, [
              ...path,
              method,
            ])
          : property(method, NEVER, { optional: true }),
      );
    }
    if (this.options.openapi32) {
      const additional = this.entries(item.additionalOperations).filter(
        ([, operation]) => isObject(operation),
      );
      members.push(
        additional.length > 0
          ? property(
              "additionalOperations",
              object(
                additional.map(([method, operation]) =>
                  this.operationMember(
                    method,
                    operation as JsonObject,
                    pathParameters,
                    [...path, "additionalOperations", method],
                  ),
                ),
              ),
            )
          : property("additionalOperations", NEVER, { optional: true }),
      );
    }
    return object(members);
  }

  private operationMember(
    method: string,
    operation: JsonObject,
    pathParameters: readonly unknown[],
    operationPath: Path,
  ): Member {
    const keyed = new Map<string, unknown>();
    if (!("$ref" in operation)) {
      const operationParameters = Array.isArray(operation.parameters)
        ? operation.parameters
        : [];
      for (const parameter of [...pathParameters, ...operationParameters]) {
        const resolved =
          isObject(parameter) && "$ref" in parameter
            ? this.resolve(String(parameter.$ref), operationPath)
            : parameter;
        const source = isObject(resolved) ? resolved : {};
        keyed.set(`${String(source.in)}-${String(source.name)}`, parameter);
      }
    }
    let type: TypeNode;
    if ("$ref" in operation) {
      type = this.ref(operation.$ref, operationPath);
    } else if (operation.operationId) {
      const operationId = String(operation.operationId).replace(/#/g, "/");
      type = reference(indexedAccess("operations", [operationId]));
      const members = this.operation(
        { ...operation, parameters: [...keyed.values()] },
        operationPath,
      );
      this.operations ??= [];
      this.operations.push(property(operationId, object(members)));
    } else {
      type = object(
        this.operation(
          { ...operation, parameters: [...keyed.values()] },
          operationPath,
        ),
      );
    }
    return property(method, type, {
      comment: documentationComment(operation),
    });
  }

  private operation(operation: JsonObject, path: Path): Member[] {
    const parameters = Array.isArray(operation.parameters)
      ? operation.parameters
      : [];
    const members: Member[] = [...this.parameters(parameters, path)];
    if (operation.requestBody) {
      const body = operation.requestBody;
      const resolved =
        isObject(body) && "$ref" in body
          ? this.resolve(String(body.$ref), path)
          : body;
      const type =
        isObject(body) && "$ref" in body
          ? this.ref(body.$ref, path)
          : this.requestBody(body, [...path, "requestBody"]);
      members.push(
        property("requestBody", type, {
          optional: !(isObject(resolved) && resolved.required),
          comment: documentationComment(body),
        }),
      );
    } else {
      members.push(property("requestBody", NEVER, { optional: true }));
    }
    members.push(
      property("responses", this.responses(operation.responses, path)),
    );
    return members;
  }

  private parameters(parameters: readonly unknown[], path: Path): Member[] {
    const locations: Member[] = [];
    for (const location of PARAMETER_LOCATIONS) {
      const entries = parameters.map((original) => ({
        original,
        resolved:
          isObject(original) && "$ref" in original
            ? this.resolve(String(original.$ref), path)
            : original,
      }));
      if (this.options.alphabetize) {
        entries.sort((left, right) =>
          String(
            (left.resolved as JsonObject | undefined)?.name ?? "",
          ).localeCompare(
            String((right.resolved as JsonObject | undefined)?.name ?? ""),
          ),
        );
      }
      const members: Member[] = [];
      for (const { original, resolved } of entries) {
        if (!isObject(resolved) || resolved.in !== location) continue;
        const name = String(resolved.name);
        const type =
          isObject(original) && "$ref" in original
            ? this.ref(original.$ref, path, resolved)
            : resolved.schema
              ? this.schema(resolved.schema, [
                  ...path,
                  "parameters",
                  location,
                  name,
                ])
              : STRING;
        members.push(
          property(name, type, {
            optional: location !== "path" && !resolved.required,
            comment: documentationComment(resolved),
          }),
        );
      }
      const allOptional = members.every(
        (member) => member.kind === "property" && member.optional,
      );
      locations.push(
        property(location, members.length > 0 ? object(members) : NEVER, {
          optional: allOptional || members.length === 0,
        }),
      );
    }
    if (this.options.openapi32) {
      locations.push(this.querystring(parameters, path));
    }
    return [property("parameters", object(locations))];
  }

  private querystring(parameters: readonly unknown[], path: Path): Member {
    for (const original of parameters) {
      const resolved =
        isObject(original) && "$ref" in original
          ? this.resolve(String(original.$ref), path)
          : original;
      if (!isObject(resolved) || resolved.in !== "querystring") continue;
      const [entry] = this.entries(resolved.content);
      const type = entry
        ? this.media(entry[1], [
            ...path,
            "parameters",
            "querystring",
            String(resolved.name),
            "content",
            entry[0],
          ])
        : UNKNOWN;
      return property("querystring", type, {
        optional: !resolved.required,
        comment: documentationComment(resolved),
      });
    }
    return property("querystring", NEVER, { optional: true });
  }

  public requestBody(body: unknown, path: Path): TypeNode {
    const source = isObject(body) ? body : {};
    const members: Member[] = [];
    for (const [contentType, media] of this.entries(source.content)) {
      const mediaPath = [...path, "content", contentType];
      const type =
        isObject(media) && "$ref" in media
          ? this.schema(media, mediaPath)
          : this.media(media, mediaPath);
      members.push(
        property(contentType, type, { comment: documentationComment(media) }),
      );
    }
    return object([
      property(
        "content",
        object(
          members.length > 0
            ? members
            : [property("*/*", NEVER, { optional: true })],
        ),
      ),
    ]);
  }

  private media(media: unknown, path: Path): TypeNode {
    if (!isObject(media)) return UNKNOWN;
    if ("$ref" in media) return this.ref(media.$ref, path);
    if (media.schema) return this.schema(media.schema, path);
    if (media.itemSchema) {
      return array(this.schema(media.itemSchema, [...path, "itemSchema"]));
    }
    return UNKNOWN;
  }

  private responses(responses: unknown, path: Path): TypeNode {
    const members: Member[] = [];
    for (const [code, response] of this.entries(responses)) {
      const type =
        isObject(response) && "$ref" in response
          ? this.ref(response.$ref, path)
          : this.response(response, [...path, "responses", code]);
      members.push(
        property(code, type, { comment: documentationComment(response) }),
      );
    }
    return members.length > 0 ? object(members) : NEVER;
  }

  public response(response: unknown, path: Path): TypeNode {
    const source = isObject(response) ? response : {};
    const headers: Member[] = [];
    for (const [name, header] of this.entries(source.headers)) {
      const isRef = isObject(header) && "$ref" in header;
      headers.push(
        property(
          name,
          isRef
            ? this.ref((header as JsonObject).$ref, path)
            : this.header(header, [...path, "headers", name]),
          {
            optional: !(isRef || (isObject(header) && header.required)),
            comment: documentationComment(header),
          },
        ),
      );
    }
    headers.push(indexSignature("name", UNKNOWN));
    const content: Member[] = [];
    for (const [contentType, media] of this.entries(source.content)) {
      content.push(
        property(
          contentType,
          this.media(media, [...path, "content", contentType]),
          {
            comment: documentationComment(media),
          },
        ),
      );
    }
    return object([
      property("headers", object(headers)),
      content.length > 0
        ? property("content", object(content))
        : property("content", NEVER, { optional: true }),
    ]);
  }

  public header(header: unknown, path: Path): TypeNode {
    const source = isObject(header) ? header : {};
    if (source.schema) return this.schema(source.schema, path);
    if (source.content) {
      const members: Member[] = [];
      for (const [contentType, media] of this.entries(source.content)) {
        const mediaPath = [...path, contentType];
        const type =
          isObject(media) && "$ref" in media
            ? this.schema(media, mediaPath)
            : this.media(media, mediaPath);
        members.push(
          property(contentType, type, { comment: documentationComment(media) }),
        );
      }
      return object(members);
    }
    return UNKNOWN;
  }

  public parameterObject(parameter: unknown, path: Path): TypeNode {
    return isObject(parameter) && parameter.schema
      ? this.schema(parameter.schema, path)
      : STRING;
  }

  public components(components: JsonObject): TypeNode {
    const members: Member[] = [];
    const kinds = this.options.openapi32 ? COMPONENT_KINDS_32 : COMPONENT_KINDS;
    for (const kind of kinds) {
      const items: Member[] = [];
      for (const [name, item] of this.entries(components[kind])) {
        const path = ["components", kind, name];
        let type: TypeNode;
        switch (kind) {
          case "schemas":
            type = this.schema(item, path);
            break;
          case "responses":
            type = this.response(item, path);
            break;
          case "parameters":
            type = this.parameterObject(item, path);
            break;
          case "requestBodies":
            type = this.requestBody(item, path);
            break;
          case "headers":
            type = this.header(item, path);
            break;
          case "pathItems":
            type = isObject(item) ? this.pathItem(item, path) : NEVER;
            break;
          case "mediaTypes":
            type = this.media(item, path);
            break;
        }
        items.push(
          property(name, type, { comment: documentationComment(item) }),
        );
      }
      const declared = kind === "schemas" ? this.aliasRecursive(items) : items;
      members.push(
        property(kind, declared.length > 0 ? object(declared) : NEVER),
      );
    }
    return object(members);
  }

  /**
   * TypeScript rejects a property whose type reaches itself through arrays or tuples
   * (TS2502) but accepts the same type in a type alias, so those schemas get one.
   */
  private aliasRecursive(schemas: readonly Member[]): Member[] {
    const references = new Map(
      schemas.flatMap((member) =>
        member.kind === "property"
          ? [
              [
                indexedAccess("components", ["schemas", member.name]),
                eagerReferences(member.type),
              ] as const,
            ]
          : [],
      ),
    );
    const reachesItself = (start: string): boolean => {
      const pending = [...(references.get(start) ?? [])];
      const visited = new Set<string>();
      for (let name = pending.pop(); name !== undefined; name = pending.pop()) {
        if (name === start) return true;
        if (visited.has(name)) continue;
        visited.add(name);
        pending.push(...(references.get(name) ?? []));
      }
      return false;
    };
    const names = new Map<string, string>();
    for (const member of schemas) {
      if (member.kind !== "property") continue;
      const access = indexedAccess("components", ["schemas", member.name]);
      if (reachesItself(access)) {
        names.set(access, this.aliasName(member.name, [...names.values()]));
      }
    }
    return schemas.map((member) => {
      if (member.kind !== "property") return member;
      const name = names.get(
        indexedAccess("components", ["schemas", member.name]),
      );
      if (name === undefined) return member;
      this.aliases.push({
        name,
        type: renameEagerReferences(member.type, names),
      });
      return { ...member, type: reference(name) };
    });
  }

  private aliasName(schema: string, taken: readonly string[]): string {
    const base = `Recursive${schema.replace(/[^A-Za-z0-9_$]/g, "_")}`;
    let name = base;
    for (let suffix = 2; taken.includes(name); suffix += 1)
      name = `${base}_${String(suffix)}`;
    return name;
  }
}
