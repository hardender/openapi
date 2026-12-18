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
