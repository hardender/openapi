# @hardender/openapi-fetch

A typed `fetch` client for OpenAPI operations.

- **Typed from your generated `operations`.** Path, query, header and body inputs are checked against the operation, and the result is the operation's JSON success response.
- **Plain `fetch` underneath.** Bring your own `fetch` for auth, cookies or tests; the client only builds the request and reads the response.
- **No runtime dependencies.**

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

### Responses

- `request()` returns the parsed JSON body, or `undefined` for `204`, `HEAD` and empty responses.
- `send()` returns the `Response` for anything else, such as files.

### Errors

| Error                  | When                                                                      |
| ---------------------- | ------------------------------------------------------------------------- |
| `OpenApiResponseError` | Non-2xx status. `status`, `response` and the parsed (or raw text) `body`. |
| `OpenApiParseError`    | A 2xx body that is not valid JSON.                                        |
| `OpenApiTimeoutError`  | The timeout elapsed.                                                      |
| `OpenApiNetworkError`  | `fetch` failed; the original error is the `cause`.                        |

All of them extend `OpenApiFetchError` and carry the `method` and path template. An abort from your own `signal` is rethrown unchanged, and a missing path parameter throws a `TypeError` before anything is sent.

## Related

- [`@hardender/openapi-import`](https://www.npmjs.com/package/@hardender/openapi-import) generates the `operations` types from an OpenAPI document.
- [`@hardender/openapi-export`](https://www.npmjs.com/package/@hardender/openapi-export) builds the OpenAPI 3.1 document from operation definitions and Standard JSON Schema.

## License

MIT
