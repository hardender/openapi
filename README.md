# OpenAPI tooling

Framework-agnostic OpenAPI 3.0, 3.1 and 3.2 tooling with no runtime dependencies.

| Package                                                | Description                                                                                      |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------ |
| [`@hardender/openapi-export`](packages/openapi-export) | Build an OpenAPI 3.2 (or 3.1, 3.0) document from operation definitions and Standard JSON Schema. |
| [`@hardender/openapi-import`](packages/openapi-import) | Generate TypeScript types from an OpenAPI 3.0, 3.1 or 3.2 document.                              |
| [`@hardender/openapi-fetch`](packages/openapi-fetch)   | Call OpenAPI operations with a typed `fetch` client.                                             |

## Development

```sh
pnpm install
pnpm format:check
pnpm typecheck
pnpm build
pnpm test
```

Tests run on Node's built-in test runner. The import package's expected outputs in `packages/openapi-import/test/fixtures` match openapi-typescript 7 for the same documents and options.

## Releasing

Each package is versioned on its own.

1. Bump `version` in the package's `package.json` and merge it to `main`.
2. Publish a GitHub release whose tag is `<package>@<version>`, for example `openapi-import@1.1.0`.
3. The `Release` workflow checks the tag against `package.json`, runs every check and publishes to npm through trusted publishing (no npm token is stored in the repository).

The first version of a package has to be published once by hand, because npm only lets you attach a trusted publisher to a package that exists. After that, add it under the package's **Settings → Trusted publishing** on npmjs.com with organization `hardender`, repository `openapi` and workflow `release.yml`.

## License

MIT
