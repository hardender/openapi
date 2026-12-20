# @hardender/openapi-fetch

A typed `fetch` client for OpenAPI operations.

- **Typed from your generated `operations`.** Path, query, header and body inputs are checked against the operation, and the result is the operation's JSON success response.
- **Plain `fetch` underneath.** Bring your own `fetch` for auth, cookies or tests; the client only builds the request and reads the response.
- **No runtime dependencies.**
- **Runs wherever `fetch` does.** Browsers, Node.js 24+, Electron and Cloudflare Workers; it only needs `fetch`, `URL` and `AbortController`.

```sh
pnpm add @hardender/openapi-fetch
```

## Usage

Generate the `operations` types with [`@hardender/openapi-import`](https://www.npmjs.com/package/@hardender/openapi-import) (or openapi-typescript), then define the operations you call:

```ts
import { createClient, defineOperation } from "@hardender/openapi-fetch";
import type { operations } from "./generated/api";

const getPet = defineOperation("pets.get", "GET", "/pets/{petId}");
const createPet = defineOperation("pets.create", "POST", "/pets");

const api = createClient<operations>({
  baseUrl: "https://api.example.com/v1",
  headers: () => ({ Authorization: `Bearer ${token}` }),
  timeoutMs: 20_000,
});

const pet = await api.request(getPet, { path: { petId: "42" } });
await api.request(createPet, { body: { name: "Rex" } });
```

The operation `id` is the key of `operations` (the OpenAPI `operationId`), so a wrong path parameter, query value or body is a type error. The input is optional when the operation has nothing required.

### Generating the operation definitions

Instead of writing `defineOperation` calls by hand, generate them next to the types with `listOperations()` from `@hardender/openapi-import`. It returns lowercase methods, so upper-case them for `defineOperation`:

```ts
import { readFile, writeFile } from "node:fs/promises";
import { listOperations } from "@hardender/openapi-import";

const document = JSON.parse(await readFile("openapi.json", "utf8"));
const entries = listOperations(document).map(
  ({ operationId, method, path }) =>
    `  ${JSON.stringify(operationId)}: defineOperation(${JSON.stringify(operationId)}, ${JSON.stringify(method.toUpperCase())}, ${JSON.stringify(path)}),`,
);
await writeFile(
  "src/generated/operations.ts",
  [
    "// Generated. Do not edit.",
    'import { defineOperation } from "@hardender/openapi-fetch";',
    "",
    "export const apiOperations = {",
    ...entries,
    "};",
    "",
  ].join("\n"),
);
```

```ts
import { apiOperations } from "./generated/operations";

const pet = await api.request(apiOperations["pets.get"], {
  path: { petId: "42" },
});
```

### Client options

| Option      | Description                                                                                          |
| ----------- | ---------------------------------------------------------------------------------------------------- |
| `baseUrl`   | `http` or `https` URL without query or fragment. Operation paths are appended to it.                 |
| `fetch`     | Called as `fetch(url, init)` with a `URL` and a plain header object. Defaults to the global `fetch`. |
| `headers`   | Headers for every request, or a function returning them.                                             |
| `timeoutMs` | Default timeout. `0` or unset means no timeout.                                                      |
| `init`      | Default `RequestInit` options such as `credentials` or `cache`.                                      |

### Request input

`path`, `query`, `headers` and `body` follow the operation. `headers` also accepts extra headers such as `Authorization`. `signal`, `timeoutMs` and the `RequestInit` options `cache`, `credentials`, `integrity`, `keepalive`, `mode`, `redirect`, `referrer` and `referrerPolicy` can be set per request; `null` removes a client default.

Path values are URL-encoded. Query arrays repeat the parameter (`tag=a&tag=b`) and `undefined` or `null` values are skipped. Bodies are sent as JSON.

### OpenAPI 3.2

- `QUERY` operations take a JSON `body` like `POST`: `defineOperation("pets.search", "QUERY", "/pets")`.
- Methods from `additionalOperations` are sent as written: `defineOperation("pets.copy", "COPY", "/pets/{petId}")`.
- An `in: "querystring"` parameter is passed as `querystring`. An object is encoded like form fields (the `application/x-www-form-urlencoded` case); a string is used as the query string as is. `query` and `querystring` cannot be combined.

### Responses

- `request()` returns the parsed JSON body, or `undefined` for `204`, `HEAD` and empty responses.
- `send()` returns the successful `Response` unread, for anything that is not JSON, such as files.

### Errors

| Error                  | When                                                                      |
| ---------------------- | ------------------------------------------------------------------------- |
| `OpenApiResponseError` | Non-2xx status. `status`, `response` and the parsed (or raw text) `body`. |
| `OpenApiParseError`    | A 2xx body that is not valid JSON.                                        |
| `OpenApiTimeoutError`  | The timeout elapsed.                                                      |
| `OpenApiNetworkError`  | `fetch` failed; the original error is the `cause`.                        |

All of them extend `OpenApiFetchError` and carry the `method` and path template. An abort from your own `signal` is rethrown unchanged, and a missing path parameter, or one that turns a path segment into `.` or `..`, throws a `TypeError` before anything is sent.

```ts
import { OpenApiResponseError } from "@hardender/openapi-fetch";

try {
  return await api.request(getPet, { path: { petId: "42" } });
} catch (error) {
  if (error instanceof OpenApiResponseError && error.status === 404) {
    return undefined;
  }
  throw error;
}
```

## Types

The types behind the client are exported for writing your own wrappers. Each takes one operation, such as `operations["pets.get"]`:

| Type                 | Description                                                                |
| -------------------- | -------------------------------------------------------------------------- |
| `RequestInput<O>`    | The input object: `path`, `query`, `headers`, `body` and call options.     |
| `RequestArgs<O>`     | `[input]`, or `[input?]` when nothing is required.                         |
| `ResponseBody<O>`    | The JSON body of the 2xx responses, `undefined` for responses without one. |
| `RequestBody<O>`     | The JSON request body.                                                     |
| `QueryString<O>`     | The OpenAPI 3.2 `querystring` parameter.                                   |
| `QueryParameters<O>` | The query parameters.                                                      |
| `PathParameters<O>`  | The path parameters.                                                       |

```ts
import type { RequestInput, ResponseBody } from "@hardender/openapi-fetch";
import type { operations } from "./generated/api";

type GetPetInput = RequestInput<operations["pets.get"]>;
type Pet = ResponseBody<operations["pets.get"]>;
```

## Related

- [`@hardender/openapi-import`](https://www.npmjs.com/package/@hardender/openapi-import) generates the `operations` types from an OpenAPI document.
- [`@hardender/openapi-export`](https://www.npmjs.com/package/@hardender/openapi-export) builds the OpenAPI document from operation definitions and Standard JSON Schema.

## License

MIT
