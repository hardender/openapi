import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  createClient,
  defineOperation,
  OpenApiNetworkError,
  OpenApiParseError,
  OpenApiResponseError,
  OpenApiTimeoutError,
  type RequestArgs,
  type ResponseBody,
} from "../src/index.ts";

interface Pet {
  id: string;
  name: string;
}

interface operations {
  "pets.list": {
    parameters: {
      query?: { tag?: string[]; limit?: number; q?: string };
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: { [name: string]: unknown };
        content: { "application/json": Pet[] };
      };
    };
  };
  "pets.get": {
    parameters: {
      query?: never;
      header?: never;
      path: { petId: string };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: { [name: string]: unknown };
        content: { "application/json": Pet };
      };
    };
  };
  "pets.create": {
    parameters: {
      query?: never;
      header: { "x-request-owner": string };
      path?: never;
      cookie?: never;
    };
    requestBody: { content: { "application/json": { name: string } } };
    responses: {
      201: {
        headers: { [name: string]: unknown };
        content: { "application/json": Pet };
      };
    };
  };
  "pets.delete": {
    parameters: {
      query?: never;
      header?: never;
      path: { petId: string };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      204: { headers: { [name: string]: unknown }; content?: never };
    };
  };
}

interface operations32 {
  "pets.search": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
      querystring?: never;
    };
    requestBody: { content: { "application/json": { q: string } } };
    responses: {
      200: {
        headers: { [name: string]: unknown };
        content: { "application/json": Pet[] };
      };
    };
  };
  "pets.filter": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
      querystring: { name?: string; tag?: string[] };
    };
    requestBody?: never;
    responses: {
      200: {
        headers: { [name: string]: unknown };
        content: { "application/json": Pet[] };
      };
    };
  };
  "pets.copy": {
    parameters: {
      query?: never;
      header?: never;
      path: { petId: string };
      cookie?: never;
      querystring?: never;
    };
    requestBody?: never;
    responses: {
      204: { headers: { [name: string]: unknown }; content?: never };
    };
  };
}

const searchPets = defineOperation("pets.search", "QUERY", "/pets");
const filterPets = defineOperation("pets.filter", "GET", "/pets/filter");
const copyPet = defineOperation("pets.copy", "COPY", "/pets/{petId}");

const listPets = defineOperation("pets.list", "GET", "/pets");
const getPet = defineOperation("pets.get", "GET", "/pets/{petId}");
const createPet = defineOperation("pets.create", "POST", "pets");
const deletePet = defineOperation("pets.delete", "DELETE", "/pets/{petId}");

type Call = { url: URL; init: RequestInit };

function recorder(response: () => Response | Promise<Response>) {
  const calls: Call[] = [];
  const fetch = async (url: URL, init: RequestInit) => {
    calls.push({ url, init });
    return response();
  };
  return { calls, fetch };
}

function json(body: unknown, init: ResponseInit = {}) {
  return new Response(JSON.stringify(body), {
    ...init,
    headers: { "Content-Type": "application/json", ...init.headers },
  });
}

function typeChecks() {
  const client = createClient<operations>({ baseUrl: "https://api.test" });
  void client.request(listPets);
  void client.request(listPets, { query: { limit: 1 } });
  // @ts-expect-error path parameters are required
  void client.request(getPet);
  // @ts-expect-error unknown path parameter
  void client.request(getPet, { path: { id: "1" } });
  // @ts-expect-error required header and body are missing
  void client.request(createPet, {});
  void client.request(createPet, {
    headers: { "x-request-owner": "a", Authorization: "Bearer t" },
    body: { name: "Rex" },
  });
  // @ts-expect-error body is not accepted
  void client.request(getPet, { path: { petId: "1" }, body: {} });
  // @ts-expect-error query values are typed
  void client.request(listPets, { query: { limit: "1" } });
  const pets: Promise<Pet[]> = client.request(listPets);
  const removed: Promise<undefined> = client.request(deletePet, {
    path: { petId: "1" },
  });
  const args: RequestArgs<operations["pets.list"]> = [];
  const body: ResponseBody<operations["pets.create"]> = { id: "1", name: "a" };
  return [pets, removed, args, body];
}
void typeChecks;

describe("createClient", () => {
  it("builds the URL from the base URL, path template and query", async () => {
    const { calls, fetch } = recorder(() => json([]));
    const client = createClient<operations>({
      baseUrl: "https://api.test/v1/",
      fetch,
    });

    await client.request(listPets, {
      query: { q: "çay & simit", tag: ["a b", "c"], limit: 2 },
    });
    await client.request(getPet, { path: { petId: "a/b c" } });
    await client.request(createPet, {
      headers: { "x-request-owner": "me" },
      body: { name: "Rex" },
    });

    assert.equal(
      calls[0]?.url.href,
      "https://api.test/v1/pets?q=%C3%A7ay%20%26%20simit&tag=a%20b&tag=c&limit=2",
    );
    assert.equal(calls[1]?.url.href, "https://api.test/v1/pets/a%2Fb%20c");
    assert.equal(calls[2]?.url.href, "https://api.test/v1/pets");
  });

  it("skips undefined and null query values", async () => {
    const { calls, fetch } = recorder(() => json([]));
    const client = createClient<operations>({
      baseUrl: "https://api.test",
      fetch,
    });

    await client.request(listPets, {
      query: { q: undefined, limit: 3 } as { limit: number },
    });

    assert.equal(calls[0]?.url.search, "?limit=3");
  });

  it("rejects path parameters that form a dot segment before sending", async () => {
    let requests = 0;
    const client = createClient<operations>({
      baseUrl: "https://api.example.com/v1",
      fetch: async () => {
        requests += 1;
        return new Response("{}");
      },
    });
    for (const petId of [".", ".."]) {
      await assert.rejects(
        client.request(getPet, { path: { petId } }),
        /must not form a "\." or "\.\." segment/,
      );
    }
    assert.equal(requests, 0);
    for (const petId of ["...", "a..b", ".hidden", "../x", "%2e%2e"]) {
      await client.request(getPet, { path: { petId } });
    }
    assert.equal(requests, 5);
  });

  it("rejects a missing path parameter before sending", async () => {
    const { calls, fetch } = recorder(() => json({}));
    const client = createClient<operations>({
      baseUrl: "https://api.test",
      fetch,
    });

    await assert.rejects(
      client.request(getPet, { path: { petId: "" } }),
      /Missing path parameter "petId"/,
    );
    assert.equal(calls.length, 0);
  });

  it("sends JSON bodies and merges headers case-insensitively", async () => {
    const { calls, fetch } = recorder(() =>
      json({ id: "1", name: "Rex" }, { status: 201 }),
    );
    const client = createClient<operations>({
      baseUrl: "https://api.test",
      fetch,
      headers: () => ({
        "User-Agent": "test",
        accept: "application/vnd.test+json",
      }),
      init: { credentials: "include" },
    });

    const pet = await client.request(createPet, {
      headers: {
        "x-request-owner": "me",
        Authorization: "Bearer t",
        skipped: undefined,
      },
      body: { name: "Rex" },
      keepalive: true,
    });

    assert.deepEqual(pet, { id: "1", name: "Rex" });
    const init = calls[0]?.init;
    assert.equal(init?.method, "POST");
    assert.equal(init?.body, JSON.stringify({ name: "Rex" }));
    assert.equal(init?.credentials, "include");
    assert.equal(init?.keepalive, true);
    assert.deepEqual(init?.headers, {
      "Content-Type": "application/json",
      "User-Agent": "test",
      accept: "application/vnd.test+json",
      "x-request-owner": "me",
      Authorization: "Bearer t",
    });
  });

  it("lets a request remove a client default with null", async () => {
    const { calls, fetch } = recorder(() => json([]));
    const client = createClient<operations>({
      baseUrl: "https://api.test",
      fetch,
      init: { credentials: "include", cache: "no-store" },
    });

    await client.request(listPets, { credentials: null });

    assert.equal("credentials" in (calls[0]?.init ?? {}), false);
    assert.equal(calls[0]?.init.cache, "no-store");
  });

  it("omits the body and Content-Type when there is no body", async () => {
    const { calls, fetch } = recorder(() => json([]));
    const client = createClient<operations>({
      baseUrl: "https://api.test",
      fetch,
    });

    await client.request(listPets);

    assert.equal(calls[0]?.init.body, undefined);
    assert.deepEqual(calls[0]?.init.headers, { Accept: "application/json" });
  });

  it("returns undefined for empty successful responses", async () => {
    const client = createClient<operations>({
      baseUrl: "https://api.test",
      fetch: async () => new Response(null, { status: 204 }),
    });
    const lengthZero = createClient<operations>({
      baseUrl: "https://api.test",
      fetch: async () =>
        new Response("", { headers: { "Content-Length": "0" } }),
    });

    assert.equal(
      await client.request(deletePet, { path: { petId: "1" } }),
      undefined,
    );
    assert.equal(await lengthZero.request(listPets), undefined);
  });

  it("throws OpenApiResponseError with the parsed or raw error body", async () => {
    const jsonError = createClient<operations>({
      baseUrl: "https://api.test",
      fetch: async () =>
        json({ error: { code: "NOT_FOUND" } }, { status: 404 }),
    });
    const textError = createClient<operations>({
      baseUrl: "https://api.test",
      fetch: async () => new Response("Bad gateway", { status: 502 }),
    });

    await assert.rejects(
      jsonError.request(getPet, { path: { petId: "1" } }),
      (error) => {
        assert.ok(error instanceof OpenApiResponseError);
        assert.equal(error.status, 404);
        assert.equal(error.method, "GET");
        assert.equal(error.path, "/pets/{petId}");
        assert.deepEqual(error.body, { error: { code: "NOT_FOUND" } });
        return true;
      },
    );
    await assert.rejects(textError.send(listPets), (error) => {
      assert.ok(error instanceof OpenApiResponseError);
      assert.equal(error.body, "Bad gateway");
      return true;
    });
  });

  it("reports an unreadable success body as a parse error", async () => {
    const client = createClient<operations>({
      baseUrl: "https://api.test",
      fetch: async () => new Response("<html>", { status: 200 }),
    });

    await assert.rejects(client.request(listPets), (error) => {
      assert.ok(error instanceof OpenApiParseError);
      assert.equal(error.status, 200);
      return true;
    });
  });

  it("returns the raw response from send", async () => {
    const client = createClient<operations>({
      baseUrl: "https://api.test",
      fetch: async () =>
        new Response("file", { headers: { "X-Name": "a.txt" } }),
    });

    const response = await client.send(listPets);

    assert.equal(response.headers.get("X-Name"), "a.txt");
    assert.equal(await response.text(), "file");
  });

  it("wraps transport failures in OpenApiNetworkError", async () => {
    const cause = new TypeError("offline");
    const client = createClient<operations>({
      baseUrl: "https://api.test",
      fetch: async () => {
        throw cause;
      },
    });

    await assert.rejects(client.request(listPets), (error) => {
      assert.ok(error instanceof OpenApiNetworkError);
      assert.equal(error.cause, cause);
      return true;
    });
  });

  function abortable(_url: URL, init: RequestInit): Promise<Response> {
    return new Promise((_resolve, reject) => {
      const fail = () => reject(new DOMException("Aborted", "AbortError"));
      if (init.signal?.aborted) fail();
      else init.signal?.addEventListener("abort", fail, { once: true });
    });
  }

  it("distinguishes an elapsed timeout from a caller abort", async () => {
    const client = createClient<operations>({
      baseUrl: "https://api.test",
      fetch: abortable,
      timeoutMs: 10,
    });

    await assert.rejects(client.request(listPets), (error) => {
      assert.ok(error instanceof OpenApiTimeoutError);
      assert.equal(error.timeoutMs, 10);
      return true;
    });

    const controller = new AbortController();
    const pending = client.request(listPets, {
      signal: controller.signal,
      timeoutMs: 10_000,
    });
    controller.abort();
    await assert.rejects(pending, { name: "AbortError" });
  });

  it("validates the base URL and timeout", async () => {
    assert.throws(() => createClient({ baseUrl: "ftp://api.test" }), TypeError);
    assert.throws(
      () => createClient({ baseUrl: "https://api.test/?a=1" }),
      TypeError,
    );
    const client = createClient<operations>({ baseUrl: "https://api.test" });
    await assert.rejects(
      client.request(listPets, { timeoutMs: -1 }),
      RangeError,
    );
  });

  it("reads the global fetch at call time", async () => {
    const original = globalThis.fetch;
    const client = createClient<operations>({ baseUrl: "https://api.test" });
    globalThis.fetch = async () => json([{ id: "1", name: "Rex" }]);
    try {
      assert.deepEqual(await client.request(listPets), [
        { id: "1", name: "Rex" },
      ]);
    } finally {
      globalThis.fetch = original;
    }
  });
});

describe("OpenAPI 3.2 operations", () => {
  function typeChecks32() {
    const client = createClient<operations32>({ baseUrl: "https://api.test" });
    void client.request(searchPets, { body: { q: "rex" } });
    void client.request(filterPets, { querystring: { name: "rex" } });
    // @ts-expect-error querystring is required
    void client.request(filterPets);
    // @ts-expect-error querystring values are typed
    void client.request(filterPets, { querystring: { name: 1 } });
    // @ts-expect-error the operation has no query parameters
    void client.request(filterPets, { querystring: {}, query: { a: "1" } });
  }
  void typeChecks32;

  it("sends QUERY with a JSON body and custom methods as written", async () => {
    const { calls, fetch } = recorder(() => json([]));
    const client = createClient<operations32>({
      baseUrl: "https://api.test",
      fetch,
    });

    await client.request(searchPets, { body: { q: "rex" } });
    const copy = createClient<operations32>({
      baseUrl: "https://api.test",
      fetch: async (url, init) => {
        calls.push({ url, init });
        return new Response(null, { status: 204 });
      },
    });
    await copy.request(copyPet, { path: { petId: "1" } });

    assert.equal(calls[0]?.init.method, "QUERY");
    assert.equal(calls[0]?.init.body, JSON.stringify({ q: "rex" }));
    assert.equal(calls[1]?.init.method, "COPY");
    assert.equal(calls[1]?.url.href, "https://api.test/pets/1");
  });

  it("serializes a querystring object as form fields or keeps a string as is", async () => {
    const { calls, fetch } = recorder(() => json([]));
    const client = createClient<operations32>({
      baseUrl: "https://api.test",
      fetch,
    });

    await client.request(filterPets, {
      querystring: { name: "a b", tag: ["x", "y"] },
    });
    await client.send(filterPets, { querystring: "?name=a+b" as never });

    assert.equal(calls[0]?.url.search, "?name=a%20b&tag=x&tag=y");
    assert.equal(calls[1]?.url.search, "?name=a+b");
  });

  it("rejects query and querystring together", async () => {
    const client = createClient<operations32>({
      baseUrl: "https://api.test",
      fetch: async () => json([]),
    });
    await assert.rejects(
      client.request(filterPets, {
        querystring: {},
        query: { a: "1" },
      } as never),
      /cannot send both query and querystring/,
    );
  });
});
