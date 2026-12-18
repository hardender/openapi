import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { z } from "zod";
import {
  createDocument,
  OpenApiExportError,
  toJsonSchema,
  type OperationDefinition,
  type ParameterDefinition,
  type StandardJSONSchemaV1,
} from "../src/index.ts";

const info = { title: "Pets", version: "1.0.0" };

const Pet = z
  .object({
    id: z.string(),
    name: z.string(),
    tags: z.array(z.string()).default([]),
  })
  .meta({ id: "Pet" });

const listPets: OperationDefinition = {
  operationId: "pets.list",
  method: "GET",
  path: "/pets",
  summary: "List pets",
  tags: ["pets"],
  security: [],
  parameters: [
    { name: "kind", in: "query", schema: z.array(z.enum(["dog", "cat"])) },
    {
      name: "limit",
      in: "query",
      schema: z.number().int().describe("Page size"),
    },
  ],
  responses: {
    200: {
      description: "Pets",
      content: { "application/json": { schema: z.array(Pet) } },
    },
  },
};

const getPet: OperationDefinition = {
  operationId: "pets.get",
  method: "get",
  path: "/pets/{petId}",
  tags: ["pets", "admin"],
  parameters: [{ name: "petId", in: "path", schema: z.string() }],
  responses: {
    404: { description: "Missing" },
    200: {
      description: "Pet",
      headers: {
        "X-Trace": {
          description: "Trace id",
          required: true,
          schema: z.string(),
        },
      },
      content: { "application/json": { schema: Pet } },
    },
  },
};

describe("createDocument", () => {
  it("builds an OpenAPI 3.2.1 document by default in a stable key order", () => {
    const document = createDocument({
      info,
      extensions: { "x-profile": "full" },
      servers: [{ url: "/v1" }],
      operations: [listPets, getPet],
      components: {
        securitySchemes: { bearer: { type: "http", scheme: "bearer" } },
      },
    });
    assert.deepEqual(Object.keys(document), [
      "openapi",
      "info",
      "x-profile",
      "servers",
      "tags",
      "paths",
      "components",
    ]);
    assert.equal(document.openapi, "3.2.1");
    assert.deepEqual(document.tags, [{ name: "admin" }, { name: "pets" }]);
    const paths = document.paths as Record<
      string,
      Record<string, Record<string, unknown>>
    >;
    assert.deepEqual(Object.keys(paths), ["/pets", "/pets/{petId}"]);
    const list = paths["/pets"]!.get!;
    assert.deepEqual(Object.keys(list), [
      "operationId",
      "summary",
      "tags",
      "security",
      "parameters",
      "responses",
    ]);
    assert.deepEqual(list.parameters, [
      {
        name: "kind",
        in: "query",
        required: false,
        style: "form",
        explode: true,
        schema: {
          type: "array",
          items: { type: "string", enum: ["dog", "cat"] },
        },
      },
      {
        name: "limit",
        in: "query",
        required: false,
        description: "Page size",
        schema: {
          type: "integer",
          minimum: Number.MIN_SAFE_INTEGER,
          maximum: Number.MAX_SAFE_INTEGER,
          description: "Page size",
        },
      },
    ]);
    const get = paths["/pets/{petId}"]!.get!;
    assert.deepEqual(Object.keys(get.responses as object), ["200", "404"]);
    assert.deepEqual((get.parameters as unknown[])[0], {
      name: "petId",
      in: "path",
      required: true,
      schema: { type: "string" },
    });
    assert.deepEqual(
      (get.responses as Record<string, Record<string, unknown>>)["200"]!
        .headers,
      {
        "X-Trace": {
          description: "Trace id",
          required: true,
          schema: { type: "string" },
        },
      },
    );
  });

  it("hoists $defs into components.schemas and rewrites references", () => {
    const document = createDocument({ info, operations: [listPets, getPet] });
    const components = document.components as Record<
      string,
      Record<string, unknown>
    >;
    assert.deepEqual(Object.keys(components.schemas!), ["Pet"]);
    const response = (document.paths as any)["/pets"].get.responses["200"]
      .content["application/json"].schema;
    assert.deepEqual(response, {
      type: "array",
      items: { $ref: "#/components/schemas/Pet" },
    });
    assert.doesNotMatch(JSON.stringify(document), /\$defs/);
  });

  it("keeps conflicting definitions apart", () => {
    const Other = z.object({ other: z.boolean() }).meta({ id: "Pet" });
    const document = createDocument({
      info,
      operations: [
        listPets,
        {
          operationId: "others.get",
          method: "get",
          path: "/others",
          responses: {
            200: {
              description: "Other",
              content: { "application/json": { schema: z.array(Other) } },
            },
          },
        },
      ],
    });
    const schemas = (document.components as any).schemas;
    assert.deepEqual(Object.keys(schemas), ["Pet", "Pet2"]);
    assert.deepEqual(schemas.Pet2.properties, { other: { type: "boolean" } });
    const items = (document.paths as any)["/others"].get.responses["200"]
      .content["application/json"].schema.items;
    assert.deepEqual(items, { $ref: "#/components/schemas/Pet2" });
  });

  it("names hoisted definitions with a custom function", () => {
    const document = createDocument({
      info,
      operations: [listPets],
      definitionName: (_name, index) => `Generated${index}`,
    });
    assert.deepEqual(Object.keys((document.components as any).schemas), [
      "Generated0",
    ]);
  });

  it("uses the output shape for responses and the input shape for requests", () => {
    const body = z.object({ tags: z.array(z.string()).default([]) });
    const document = createDocument({
      info,
      operations: [
        {
          operationId: "pets.create",
          method: "post",
          path: "/pets",
          requestBody: {
            required: true,
            content: { "application/json": { schema: body } },
          },
          responses: {
            201: {
              description: "Created",
              content: { "application/json": { schema: body } },
            },
          },
        },
      ],
    });
    const operation = (document.paths as any)["/pets"].post;
    assert.deepEqual(
      operation.requestBody.content["application/json"].schema.required,
      undefined,
    );
    assert.deepEqual(
      operation.responses["201"].content["application/json"].schema.required,
      ["tags"],
    );
    assert.equal(operation.requestBody.required, true);
  });

  it("accepts plain JSON Schema and any Standard JSON Schema vendor", () => {
    const calls: unknown[] = [];
    const custom: StandardJSONSchemaV1 = {
      "~standard": {
        version: 1,
        vendor: "custom",
        jsonSchema: {
          input: (options) => (
            calls.push(options),
            { type: "string", $schema: "x" }
          ),
          output: () => ({ type: "number" }),
        },
      },
    };
    const plain = { type: "boolean" };
    const document = createDocument({
      info,
      libraryOptions: { strict: true },
      operations: [
        {
          operationId: "flags.set",
          method: "put",
          path: "/flags",
          requestBody: { content: { "text/plain": { schema: custom } } },
          responses: {
            200: {
              description: "Saved",
              content: { "application/json": { schema: plain } },
            },
          },
        },
      ],
    });
    const operation = (document.paths as any)["/flags"].put;
    assert.deepEqual(operation.requestBody, {
      content: { "text/plain": { schema: { type: "string" } } },
    });
    assert.deepEqual(calls, [
      { target: "draft-2020-12", libraryOptions: { strict: true } },
    ]);
    assert.notEqual(
      operation.responses["200"].content["application/json"].schema,
      plain,
    );
    assert.deepEqual(plain, { type: "boolean" });
  });

  it("rejects inconsistent operations", () => {
    const base = { method: "get", responses: {} } as const;
    assert.throws(
      () =>
        createDocument({
          info,
          operations: [{ ...base, operationId: "a", path: "/a/{id}" }],
        }),
      OpenApiExportError,
    );
    assert.throws(
      () =>
        createDocument({
          info,
          operations: [
            { ...base, operationId: "a", path: "/a" },
            { ...base, operationId: "a", path: "/b" },
          ],
        }),
      /Duplicate operationId a/,
    );
    assert.throws(
      () =>
        createDocument({
          info,
          operations: [
            { ...base, operationId: "a", path: "/a" },
            { ...base, operationId: "b", path: "/a", method: "GET" },
          ],
        }),
      /Duplicate operation GET \/A/,
    );
    assert.throws(
      () =>
        createDocument({
          info,
          operations: [{ ...base, operationId: "a", path: "a" }],
        }),
      /must start with/,
    );
  });
});

describe("toJsonSchema", () => {
  it("rejects Standard Schema validators without JSON Schema support", () => {
    const validator = {
      "~standard": { version: 1, vendor: "legacy" },
    } as unknown as StandardJSONSchemaV1;
    assert.throws(
      () => toJsonSchema(validator, "input"),
      /legacy schema does not implement Standard JSON Schema/,
    );
  });
});

describe("OpenAPI versions", () => {
  const nullablePet = z
    .object({ name: z.string(), tag: z.string().nullable() })
    .meta({ id: "NullablePet" });
  const operation: OperationDefinition = {
    operationId: "pets.get",
    method: "GET",
    path: "/pets",
    responses: {
      200: {
        description: "Pet",
        content: { "application/json": { schema: nullablePet } },
      },
    },
  };

  it("writes 3.1 schemas as JSON Schema 2020-12", () => {
    const document = createDocument({
      openapi: "3.1.0",
      info,
      operations: [operation],
    });
    assert.equal(document.openapi, "3.1.0");
    const schemas = (document.components as { schemas: Record<string, any> })
      .schemas;
    assert.deepEqual(schemas.NullablePet.properties.tag, {
      type: ["string", "null"],
    });
  });

  it("writes 3.0 schemas with nullable and hoists definitions", () => {
    const document = createDocument({
      openapi: "3.0.4",
      info,
      operations: [operation],
    });
    assert.equal(document.openapi, "3.0.4");
    const paths = document.paths as Record<string, any>;
    assert.deepEqual(
      paths["/pets"].get.responses[200].content["application/json"].schema,
      { $ref: "#/components/schemas/NullablePet" },
    );
    const schemas = (document.components as { schemas: Record<string, any> })
      .schemas;
    assert.deepEqual(schemas.NullablePet.properties.tag, {
      nullable: true,
      type: "string",
    });
  });

  it("does not mistake a property named definitions for a definitions block", () => {
    const document = createDocument({
      openapi: "3.0.4",
      info,
      operations: [
        {
          ...operation,
          responses: {
            200: {
              description: "Wrapper",
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    properties: { definitions: { type: "string" } },
                  },
                },
              },
            },
          },
        },
      ],
    });
    assert.equal(document.components, undefined);
  });

  it("supports the OpenAPI 3.2 additions", () => {
    const document = createDocument({
      info,
      self: "https://api.example.com/openapi.json",
      tags: [
        { name: "pets", summary: "Pets", kind: "nav" },
        { name: "cats", parent: "pets" },
      ],
      operations: [
        {
          operationId: "pets.search",
          method: "QUERY",
          path: "/pets",
          tags: ["pets"],
          requestBody: {
            required: true,
            content: {
              "application/json": { schema: z.object({ q: z.string() }) },
            },
          },
          responses: {
            200: {
              summary: "Matches",
              description: "Matching pets as JSON lines",
              content: {
                "application/jsonl": {
                  itemSchema: z.object({ name: z.string() }),
                },
              },
            },
          },
        },
        {
          operationId: "pets.copy",
          method: "COPY",
          path: "/pets/{petId}",
          parameters: [{ name: "petId", in: "path", schema: z.string() }],
          responses: { 204: { description: "Copied" } },
        },
        {
          operationId: "pets.filter",
          method: "GET",
          path: "/pets/filter",
          parameters: [
            {
              name: "filter",
              in: "querystring",
              content: {
                "application/x-www-form-urlencoded": {
                  schema: z.object({ name: z.string().optional() }),
                },
              },
            },
          ],
          responses: { 200: { description: "Pets" } },
        },
      ],
    });
    assert.equal(document.openapi, "3.2.1");
    assert.equal(document.$self, "https://api.example.com/openapi.json");
    assert.deepEqual(Object.keys(document).slice(0, 3), [
      "openapi",
      "$self",
      "info",
    ]);
    const paths = document.paths as Record<string, any>;
    assert.equal(paths["/pets"].query.operationId, "pets.search");
    assert.deepEqual(Object.keys(paths["/pets"].query.responses[200]), [
      "summary",
      "description",
      "content",
    ]);
    assert.ok(
      paths["/pets"].query.responses[200].content["application/jsonl"]
        .itemSchema,
    );
    assert.equal(
      paths["/pets/{petId}"].additionalOperations.COPY.operationId,
      "pets.copy",
    );
    const querystring = paths["/pets/filter"].get.parameters[0];
    assert.equal(querystring.in, "querystring");
    assert.equal(querystring.schema, undefined);
    assert.ok(querystring.content["application/x-www-form-urlencoded"].schema);
    assert.deepEqual(document.tags, [
      { name: "pets", summary: "Pets", kind: "nav" },
      { name: "cats", parent: "pets" },
    ]);
  });

  it("rejects 3.2 features in older documents", () => {
    const query: OperationDefinition = { ...operation, method: "QUERY" };
    assert.throws(
      () => createDocument({ openapi: "3.1.0", info, operations: [query] }),
      /QUERY method requires OpenAPI 3.2/,
    );
    assert.throws(
      () =>
        createDocument({
          openapi: "3.1.0",
          info,
          operations: [{ ...operation, method: "COPY" }],
        }),
      /requires OpenAPI 3.2/,
    );
    assert.throws(
      () =>
        createDocument({
          openapi: "3.1.0",
          info,
          tags: [{ name: "pets", kind: "nav" }],
          operations: [operation],
        }),
      /Tag kind requires OpenAPI 3.2/,
    );
    assert.throws(
      () =>
        createDocument({
          openapi: "3.0.4",
          info,
          self: "https://example.com",
          operations: [operation],
        }),
      /\$self requires OpenAPI 3.2/,
    );
    assert.throws(
      () =>
        createDocument({
          openapi: "4.0.0" as "3.2.0",
          info,
          operations: [operation],
        }),
      /Unsupported OpenAPI version 4.0.0/,
    );
  });

  it("validates querystring and content parameters", () => {
    const form = {
      "application/x-www-form-urlencoded": { schema: z.object({}) },
    };
    const build = (parameters: readonly ParameterDefinition[]) =>
      createDocument({
        info,
        operations: [{ ...operation, parameters }],
      });
    assert.throws(
      () =>
        build([
          { name: "a", in: "querystring", content: form },
          { name: "b", in: "query", schema: z.string() },
        ]),
      /cannot combine querystring and query/,
    );
    assert.throws(
      () =>
        build([
          { name: "a", in: "querystring", content: form },
          { name: "b", in: "querystring", content: form },
        ]),
      /more than one querystring/,
    );
    assert.throws(
      () => build([{ name: "a", in: "querystring", schema: z.string() }]),
      /must use content/,
    );
    assert.throws(
      () =>
        build([
          {
            name: "a",
            in: "query",
            content: { ...form, "application/json": { schema: z.object({}) } },
          },
        ]),
      /exactly one media type/,
    );
    assert.throws(
      () => build([{ name: "a", in: "query" } as never]),
      /needs either a schema or content/,
    );
  });
});
