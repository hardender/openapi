import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";
import { format } from "prettier";
import {
  generateTypes,
  listOperations,
  UnsupportedSchemaError,
} from "../src/index.ts";

const fixtures = new URL("./fixtures/", import.meta.url);
const variants = {
  default: {},
  sorted: { alphabetize: true, exportType: true },
} as const;

async function readJson(name: string): Promise<unknown> {
  return JSON.parse(await readFile(new URL(name, fixtures), "utf8"));
}

describe("generateTypes", async () => {
  const documents = (await readdir(fixtures)).filter((file) =>
    file.endsWith(".json"),
  );
  for (const file of documents) {
    for (const [variant, options] of Object.entries(variants)) {
      it(`matches the expected output for ${file} (${variant})`, async () => {
        const document = await readJson(file);
        const expected = await readFile(
          new URL(file.replace(/\.json$/, `.${variant}.ts`), fixtures),
          "utf8",
        );
        const actual = await format(generateTypes(document, options), {
          parser: "typescript",
        });
        assert.equal(actual, expected);
      });
    }
  }

  it("does not mutate the input document", async () => {
    const document = await readJson("composition.json");
    const snapshot = structuredClone(document);
    generateTypes(document, variants.sorted);
    assert.deepEqual(document, snapshot);
  });

  it("emits source that the TypeScript compiler accepts", async () => {
    const directory = await mkdtemp(join(tmpdir(), "openapi-import-"));
    try {
      for (const [variant, options] of Object.entries(variants)) {
        const source = generateTypes(
          await readJson("composition.json"),
          options,
        );
        assert.doesNotMatch(source, /\n\n/);
        await writeFile(join(directory, `${variant}.ts`), source);
      }
      const tsc = fileURLToPath(
        new URL("../../../node_modules/.bin/tsc", import.meta.url),
      );
      const result = spawnSync(
        tsc,
        [
          "--ignoreConfig",
          "--noEmit",
          "--strict",
          "--skipLibCheck",
          join(directory, "default.ts"),
          join(directory, "sorted.ts"),
        ],
        { encoding: "utf8", cwd: directory },
      );
      assert.equal(result.status, 0, result.stdout + result.stderr);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  for (const [variant, options] of Object.entries(variants))
    it(`emits recursive schemas that the TypeScript compiler accepts (${variant})`, async () => {
      const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` });
      const source = generateTypes(
        {
          openapi: "3.2.1",
          info: { title: "x", version: "1" },
          components: {
            schemas: {
              Json: {
                anyOf: [
                  { type: "string" },
                  { type: "array", items: ref("Json") },
                  { type: "object", additionalProperties: ref("Json") },
                ],
              },
              Left: { anyOf: [{ type: "string" }, ref("Right")] },
              Right: { type: "array", items: ref("Left") },
              "tree-node": { type: "array", items: ref("tree-node") },
              tree_node: { type: "array", items: ref("tree_node") },
              Comment: {
                type: "object",
                properties: {
                  replies: { type: "array", items: ref("Comment") },
                },
              },
              UsesJson: { type: "array", items: ref("Json") },
            },
          },
        },
        options,
      );
      assert.deepEqual(
        [...source.matchAll(/^type (\w+) =/gm)].map((match) => match[1]).sort(),
        [
          "RecursiveJson",
          "RecursiveLeft",
          "RecursiveRight",
          "Recursivetree_node",
          "Recursivetree_node_2",
        ],
      );
      const directory = await mkdtemp(join(tmpdir(), "openapi-import-"));
      try {
        const file = join(directory, "recursive.ts");
        await writeFile(
          file,
          `${source}
type Schemas = components["schemas"];
export const json: Schemas["Json"] = ["a", { b: ["c", {}] }];
export const left: Schemas["Left"] = ["a", ["b", []]];
// @ts-expect-error numbers are not part of the schema
export const wrongJson: Schemas["Json"] = ["a", { b: [1] }];
// @ts-expect-error numbers are not part of the schema
export const wrongLeft: Schemas["Left"] = [[1]];
`,
        );
        const tsc = fileURLToPath(
          new URL("../../../node_modules/.bin/tsc", import.meta.url),
        );
        const result = spawnSync(
          tsc,
          ["--ignoreConfig", "--noEmit", "--strict", file],
          { encoding: "utf8", cwd: directory },
        );
        assert.equal(result.status, 0, result.stdout + result.stderr);
      } finally {
        await rm(directory, { recursive: true, force: true });
      }
    });

  it("respects a custom indent", async () => {
    const source = generateTypes(await readJson("minimal.json"), {
      indent: "\t",
    });
    assert.match(source, /\n\tschemas: never;/);
  });

  it("rejects unsupported documents and keywords", () => {
    assert.throws(
      () => generateTypes({ swagger: "2.0" }),
      UnsupportedSchemaError,
    );
    const document = (schema: unknown) => ({
      openapi: "3.1.0",
      info: { title: "x", version: "1" },
      components: { schemas: { Broken: schema } },
    });
    assert.throws(
      () =>
        generateTypes(
          document({ oneOf: [], discriminator: { propertyName: "kind" } }),
        ),
      /"discriminator" keyword is not supported at #\/components\/schemas\/Broken/,
    );
    assert.throws(
      () => generateTypes(document({ $ref: "other.json#/Pet" })),
      /Only local references are supported/,
    );
    assert.throws(
      () => generateTypes(document({ $ref: "#/components/schemas/Missing" })),
      /Could not resolve reference/,
    );
    assert.throws(
      () => generateTypes(document({ type: "file" })),
      /Unknown schema type "file"/,
    );
  });
});

describe("listOperations", () => {
  it("lists operations with an operationId in document order", async () => {
    assert.deepEqual(listOperations(await readJson("composition.json")), [
      { operationId: "pets.get", method: "get", path: "/pets/{petId}" },
      { operationId: "pets.delete", method: "delete", path: "/pets/{petId}" },
      { operationId: "pets.patch", method: "patch", path: "/pets/{petId}" },
    ]);
  });
});

describe("OpenAPI 3.2", () => {
  const document = {
    openapi: "3.2.1",
    info: { title: "Pets", version: "1" },
    paths: {
      "/pets": {
        get: {
          operationId: "pets.filter",
          parameters: [
            {
              name: "filter",
              in: "querystring",
              required: true,
              content: {
                "application/x-www-form-urlencoded": {
                  schema: {
                    type: "object",
                    properties: { name: { type: "string" } },
                  },
                },
              },
            },
          ],
          responses: {
            200: {
              description: "Pets",
              content: {
                "application/json": { $ref: "#/components/mediaTypes/Pets" },
              },
            },
          },
        },
        query: {
          operationId: "pets.search",
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: { q: { type: "string" } },
                  required: ["q"],
                },
              },
            },
          },
          responses: {
            200: {
              summary: "Matches",
              description: "Matches as JSON lines",
              content: {
                "application/jsonl": {
                  itemSchema: { $ref: "#/components/schemas/Pet" },
                },
              },
            },
          },
        },
        additionalOperations: {
          COPY: {
            operationId: "pets.copy",
            responses: { 204: { description: "Copied" } },
          },
        },
      },
    },
    components: {
      schemas: {
        Pet: {
          type: "object",
          properties: { name: { type: "string" } },
          required: ["name"],
        },
      },
      mediaTypes: {
        Pets: {
          schema: {
            type: "array",
            items: { $ref: "#/components/schemas/Pet" },
          },
        },
      },
    },
  };

  it("types QUERY, additionalOperations, querystring, itemSchema and mediaTypes", async () => {
    const source = generateTypes(document, { alphabetize: true });
    assert.match(
      source,
      /additionalOperations: \{\n\s+COPY: operations\["pets\.copy"\];/,
    );
    assert.match(source, /query: operations\["pets\.search"\];/);
    assert.match(source, /querystring: \{\n\s+name\?: string;\n\s+\};/);
    assert.match(
      source,
      /"application\/jsonl": components\["schemas"\]\["Pet"\]\[\];/,
    );
    assert.match(
      source,
      /"application\/json": components\["mediaTypes"\]\["Pets"\];/,
    );
    assert.match(
      source,
      /mediaTypes: \{\n\s+Pets: components\["schemas"\]\["Pet"\]\[\];/,
    );

    const directory = await mkdtemp(join(tmpdir(), "openapi-import-32-"));
    try {
      await writeFile(join(directory, "api.ts"), source);
      await writeFile(
        join(directory, "use.ts"),
        [
          'import type { components, operations, paths } from "./api";',
          "type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;",
          "const checks: [",
          '  Equal<operations["pets.filter"]["parameters"]["querystring"], { name?: string }>,',
          '  Equal<operations["pets.search"]["responses"][200]["content"]["application/jsonl"], components["schemas"]["Pet"][]>,',
          '  Equal<paths["/pets"]["additionalOperations"]["COPY"], operations["pets.copy"]>,',
          '  Equal<paths["/pets"]["query"], operations["pets.search"]>,',
          "] = [true, true, true, true];",
          "export { checks };",
        ].join("\n"),
      );
      const tsc = fileURLToPath(
        new URL("../../../node_modules/.bin/tsc", import.meta.url),
      );
      const result = spawnSync(
        tsc,
        [
          "--ignoreConfig",
          "--noEmit",
          "--strict",
          "--skipLibCheck",
          "--module",
          "nodenext",
          join(directory, "use.ts"),
        ],
        { encoding: "utf8", cwd: directory },
      );
      assert.equal(result.status, 0, result.stdout + result.stderr);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it("adds query, additionalOperations, querystring and mediaTypes only to 3.2 documents", async () => {
    const composition = (await readJson("composition.json")) as object;
    const source31 = generateTypes(composition);
    assert.doesNotMatch(
      source31,
      /trace\?: never;\n\s+query\?: never|additionalOperations|querystring|mediaTypes/,
    );
    const source32 = generateTypes({ ...composition, openapi: "3.2.0" });
    assert.match(source32, /trace\?: never;\n\s+query\?: never;/);
    assert.match(source32, /additionalOperations\?: never;/);
    assert.match(source32, /querystring\?: never;/);
    assert.match(source32, /mediaTypes: never;/);
  });

  it("lists QUERY and additionalOperations methods", () => {
    assert.deepEqual(listOperations(document), [
      { operationId: "pets.filter", method: "get", path: "/pets" },
      { operationId: "pets.search", method: "query", path: "/pets" },
      { operationId: "pets.copy", method: "COPY", path: "/pets" },
    ]);
  });
});
