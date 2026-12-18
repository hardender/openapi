import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { z } from "zod";
import {
  createDocument,
  OpenApiExportError,
  toJsonSchema,
  type OperationDefinition,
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
  it("builds an OpenAPI 3.1 document in a stable key order", () => {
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
    assert.equal(document.openapi, "3.1.0");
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
