# @hardender/openapi-import

Generate TypeScript types from an OpenAPI 3.0, 3.1 or 3.2 document.

- **No TypeScript compiler dependency.** Types are printed as text, so the package keeps working across TypeScript 6, 7 and later.
- **No runtime dependencies.**
- **Drop-in output.** For 3.0 and 3.1 documents the generated `paths`, `webhooks`, `components`, `$defs` and `operations` declarations have the same shape as [openapi-typescript](https://github.com/openapi-ts/openapi-typescript) 7, so code written against those types keeps compiling.
- **OpenAPI 3.2.** `query` operations, `additionalOperations`, `in: "querystring"` parameters, `itemSchema` and `components.mediaTypes` are typed too.

```sh
pnpm add -D @hardender/openapi-import
```

## Usage

```ts
import { readFile, writeFile } from "node:fs/promises";
import { generateTypes } from "@hardender/openapi-import";

const document = JSON.parse(await readFile("openapi.json", "utf8"));
const source = generateTypes(document, { alphabetize: true, exportType: true });
await writeFile(
  "src/generated/api.ts",
  `// Generated. Do not edit.\n\n${source}`,
);
```

```ts
import type { operations } from "./generated/api";

type Pet =
  operations["pets.get"]["responses"][200]["content"]["application/json"];
```

The output is valid, readable TypeScript. Run your formatter (for example Prettier) over it if you want it to match your code style.

### CLI

```sh
openapi-import openapi.json --alphabetize --export-type -o src/generated/api.ts
openapi-import https://example.com/openapi.json --header "// Generated. Do not edit."
openapi-import openapi.json --alphabetize --export-type -o src/generated/api.ts --check
```

`--check` writes nothing; it exits with an error when the `--output` file is missing or differs from what would be generated, which is handy in CI. It compares the generator's own output, so use it when you commit that output unformatted.

### Options

| Option                 | Default  | Description                                                              |
| ---------------------- | -------- | ------------------------------------------------------------------------ |
| `alphabetize`          | `false`  | Sort paths, properties, responses and parameters.                        |
| `exportType`           | `false`  | Emit root declarations as `type` aliases instead of interfaces.          |
| `additionalProperties` | `false`  | Treat objects without `additionalProperties` as open records.            |
| `defaultNonNullable`   | `true`   | Properties with a `default` are required outside of requests/parameters. |
| `emptyObjectsUnknown`  | `false`  | Use `Record<string, unknown>` instead of `Record<string, never>`.        |
| `indent`               | 4 spaces | Indentation of the generated source.                                     |

`listOperations(document)` returns `{ operationId, method, path }` for every operation, which is handy for generating an operation map next to the types. Fixed methods are lowercase (`get`, …, `query`); `additionalOperations` methods keep their capitalization (`COPY`).

## OpenAPI 3.2

For 3.2 documents every path item also gets `query` and `additionalOperations`, every parameters object gets `querystring`, and `components` gets `mediaTypes`; absent ones are `never`, like the other methods and locations.

- `additionalOperations: { COPY: operations["pets.copy"] }` keeps the method's capitalization.
- `querystring` is the type of the parameter's single `content` media type, for example the object behind `application/x-www-form-urlencoded`.
- A media type with `itemSchema` (and no `schema`) becomes an array of the item type, matching how OpenAPI models sequential media such as `application/jsonl`.
- `$ref`s to `#/components/mediaTypes/...` resolve to `components["mediaTypes"][...]`.

## Supported schemas

Everything that affects the shape of a type is supported: `type` (including type arrays), `properties`, `required`, `additionalProperties`, `patternProperties`, `items`, `prefixItems`, `enum`, `const`, `allOf`, `anyOf`, `oneOf`, `nullable` (3.0), `readOnly`, `$defs` and local `$ref`s. Titles, descriptions, formats, defaults, examples and `deprecated` become JSDoc comments.

A component schema that contains itself through an array or tuple, such as a JSON value, is emitted through a `type Recursive<Name>` alias, because TypeScript rejects it as a plain property. Cycles through a `$ref` into a schema's `properties` are not rewritten, and a union that directly contains itself has no TypeScript equivalent; the compiler reports both.

Validation-only keywords such as `pattern`, `minimum` or `propertyNames` cannot be expressed in TypeScript and are ignored; the resulting type is wider, never narrower.

Instead of silently producing a wrong type, the generator throws an `UnsupportedSchemaError` (with a JSON pointer) for:

- references to other files or URLs, and references that do not resolve,
- `discriminator`, `$dynamicRef` and `$recursiveRef`,
- unknown `type` values.

## Related

- [`@hardender/openapi-export`](https://www.npmjs.com/package/@hardender/openapi-export) builds the OpenAPI document from operation definitions and Standard JSON Schema.
- [`@hardender/openapi-fetch`](https://www.npmjs.com/package/@hardender/openapi-fetch) calls the operations with a typed `fetch` client.

## License

MIT
