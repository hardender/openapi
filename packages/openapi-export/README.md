# @hardender/openapi-export

Build an OpenAPI 3.0, 3.1 or 3.2 document from plain operation definitions.

- **Framework-agnostic.** Describe operations as data; use them with Hono, Express, Fastify, Bun or anything else.
- **Validator-agnostic.** Schemas can be any [Standard JSON Schema](https://standardschema.dev) validator (Zod 4, Valibot, ArkType, ...) or plain JSON Schema objects.
- **OpenAPI 3.2.1 by default.** Pick `3.1.x` or `3.0.x` with one option.
- **No runtime dependencies.**

```sh
pnpm add @hardender/openapi-export
```

## Usage

```ts
import { createDocument } from "@hardender/openapi-export";
import { z } from "zod";

const Pet = z.object({ id: z.string(), name: z.string() }).meta({ id: "Pet" });

const document = createDocument({
  info: { title: "Pets API", version: "1.0.0" },
  servers: [{ url: "/v1" }],
  components: {
    securitySchemes: { bearer: { type: "http", scheme: "bearer" } },
  },
  operations: [
    {
      operationId: "pets.get",
      method: "GET",
      path: "/pets/{petId}",
      summary: "Get a pet",
      tags: ["pets"],
      security: [{ bearer: [] }],
      parameters: [{ name: "petId", in: "path", schema: z.string() }],
      responses: {
        200: {
          description: "The pet",
          content: { "application/json": { schema: Pet } },
        },
        404: { description: "Not found" },
      },
    },
  ],
});
```

- Requests (`parameters`, `requestBody`) use each schema's **input** shape; responses and response headers use the **output** shape.
- Nested `$defs` (or `definitions` for 3.0) are hoisted into `components.schemas` and references are rewritten. Identical definitions share one component; pass `definitionName` to choose names yourself.
- Query parameters that accept arrays get `style: "form"` and `explode: true` unless you set them.
- A parameter without a `description` inherits the schema's description.
- Document fields are written in a stable order (`openapi`, `$self`, `info`, extensions, `servers`, `tags`, `paths`, `components`), and paths keep the order of the operations, so the output is safe to commit and diff.

### OpenAPI versions

| `openapi`           | Schemas                                                                                                              |
| ------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `"3.2.1"` (default) | JSON Schema 2020-12, plus the 3.2 additions below.                                                                   |
| `"3.1.x"`           | JSON Schema 2020-12.                                                                                                 |
| `"3.0.x"`           | Standard JSON Schema validators are asked for the `openapi-3.0` target (`nullable`); plain objects are copied as is. |

OpenAPI 3.2 additions, rejected with an `OpenApiExportError` in older documents:

- `method: "QUERY"`, and any other method token (for example `"COPY"`), which is written to the path's `additionalOperations` with the given capitalization.
- `in: "querystring"` parameters, described with `content` (usually `application/x-www-form-urlencoded`) instead of `schema`. An operation can have one, and not together with `in: "query"` parameters.
- `itemSchema` on a media type for sequential media such as `application/jsonl` or `text/event-stream`.
- `summary` on responses, `summary`, `parent` and `kind` on tags, and the document `$self` (`self` option).

```ts
createDocument({
  info,
  operations: [
    {
      operationId: "pets.search",
      method: "QUERY",
      path: "/pets",
      requestBody: {
        content: { "application/json": { schema: SearchSchema } },
      },
      responses: {
        200: {
          description: "Matches as JSON lines",
          content: { "application/jsonl": { itemSchema: Pet } },
        },
      },
    },
  ],
});
```

### Options

| Option           | Description                                                                                  |
| ---------------- | -------------------------------------------------------------------------------------------- |
| `openapi`        | `"3.2.1"` (default), `"3.1.x"` or `"3.0.x"`.                                                 |
| `self`           | OpenAPI 3.2 `$self` URI.                                                                     |
| `info`           | The OpenAPI `info` object.                                                                   |
| `operations`     | Operation definitions.                                                                       |
| `extensions`     | Document-level `x-` fields, written right after `info`.                                      |
| `servers`        | The `servers` array.                                                                         |
| `tags`           | Tag objects. Defaults to the sorted, unique tags of the operations.                          |
| `components`     | Components such as `securitySchemes`.                                                        |
| `libraryOptions` | Passed to Standard JSON Schema converters, for example `{ unrepresentable: "any" }` for Zod. |
| `definitionName` | `(name, index) => string` for hoisted `$defs` entries.                                       |

`createDocument` throws an `OpenApiExportError` for duplicate operation ids or method/path pairs, invalid methods, 3.2 features in older documents, invalid `querystring` or `content` parameters, paths that do not start with `/`, and path templates whose parameters do not match the declared path parameters.

`toJsonSchema(schema, "input" | "output", libraryOptions?, target?)` converts a single schema the same way; `target` is `draft-2020-12` (default) or `openapi-3.0`.

## Related

- [`@hardender/openapi-import`](https://www.npmjs.com/package/@hardender/openapi-import) generates TypeScript types from the document.
- [`@hardender/openapi-fetch`](https://www.npmjs.com/package/@hardender/openapi-fetch) calls the operations with a typed `fetch` client.

## License

MIT
