import {
  OpenApiFetchError,
  OpenApiNetworkError,
  OpenApiParseError,
  OpenApiResponseError,
  OpenApiTimeoutError,
} from "./errors.ts";
import type {
  CallOptions,
  HeaderValues,
  Operation,
  OperationMethod,
  ParameterValue,
  RequestArgs,
  RequestOptions,
  ResponseBody,
} from "./types.ts";

export type Fetcher = (input: URL, init: RequestInit) => Promise<Response>;

export interface ClientOptions {
  readonly baseUrl: string | URL;
  readonly fetch?: Fetcher | undefined;
  readonly headers?: HeaderValues | (() => HeaderValues) | undefined;
  readonly timeoutMs?: number | undefined;
  readonly init?: RequestOptions | undefined;
}

export type OperationOf<TOperations> = Operation<
  Extract<keyof TOperations, string>
>;

export interface Client<TOperations> {
  send<TOperation extends OperationOf<TOperations>>(
    operation: TOperation,
    ...args: RequestArgs<TOperations[TOperation["id"]]>
  ): Promise<Response>;
  request<TOperation extends OperationOf<TOperations>>(
    operation: TOperation,
    ...args: RequestArgs<TOperations[TOperation["id"]]>
  ): Promise<ResponseBody<TOperations[TOperation["id"]]>>;
}

type Values = Readonly<
  Record<string, ParameterValue | readonly ParameterValue[]>
>;

type Input = CallOptions &
  Readonly<{
    path?: Values | undefined;
    query?: Values | undefined;
    querystring?: Values | string | undefined;
    headers?: HeaderValues | undefined;
    body?: unknown;
  }>;

const REQUEST_OPTIONS = [
  "cache",
  "credentials",
  "integrity",
  "keepalive",
  "mode",
  "redirect",
  "referrer",
  "referrerPolicy",
] as const satisfies readonly (keyof RequestOptions)[];

export function defineOperation<
  const TId extends string,
  const TMethod extends OperationMethod,
  const TPath extends string,
>(id: TId, method: TMethod, path: TPath): Operation<TId, TMethod, TPath> {
  return Object.freeze({ id, method, path });
}

export function createClient<TOperations>(
  options: ClientOptions,
): Client<TOperations> {
  const root = normalizeBaseUrl(options.baseUrl);
  const fetcher: Fetcher =
    options.fetch ?? ((input, init) => globalThis.fetch(input, init));

  async function perform<TResult>(
    operation: Operation,
    input: Input,
    read: (response: Response) => Promise<TResult>,
  ): Promise<TResult> {
    const { method, path } = operation;
    if (input.query !== undefined && input.querystring !== undefined) {
      throw new TypeError(
        `${method} ${path} cannot send both query and querystring`,
      );
    }
    const query =
      typeof input.querystring === "string"
        ? input.querystring.replace(/^\?/, "")
        : formatQuery(input.querystring ?? input.query).slice(1);
    const url = new URL(
      root + formatPath(path, input.path) + (query ? `?${query}` : ""),
    );
    const headers: Record<string, string> = { Accept: "application/json" };
    if (input.body !== undefined) {
      setHeader(headers, "Content-Type", "application/json");
    }
    const defaults =
      typeof options.headers === "function"
        ? options.headers()
        : options.headers;
    mergeHeaders(headers, defaults);
    mergeHeaders(headers, input.headers);

    const timeoutMs = input.timeoutMs ?? options.timeoutMs;
    const lifecycle = requestLifecycle(input.signal, timeoutMs);
    const init: RequestInit = { ...options.init, method, headers };
    for (const key of REQUEST_OPTIONS) {
      const value = input[key];
      if (value === null) delete init[key];
      else if (value !== undefined) Object.assign(init, { [key]: value });
    }
    if (input.body !== undefined) init.body = JSON.stringify(input.body);
    if (lifecycle.signal) init.signal = lifecycle.signal;

    try {
      const response = await fetcher(url, init);
      if (!response.ok) {
        const body = hasEmptyBody(response, method)
          ? undefined
          : await readErrorBody(response);
        throw new OpenApiResponseError(response, body, method, path);
      }
      return await read(response);
    } catch (error) {
      if (error instanceof OpenApiFetchError) throw error;
      if (lifecycle.timedOut()) {
        throw new OpenApiTimeoutError(timeoutMs ?? 0, method, path);
      }
      if (isAbortError(error)) throw error;
      throw new OpenApiNetworkError(method, path, error);
    } finally {
      lifecycle.cleanup();
    }
  }

  return Object.freeze({
    send(operation: Operation, input: Input = {}) {
      return perform(operation, input, async (response) => response);
    },
    request(operation: Operation, input: Input = {}) {
      return perform(operation, input, async (response) => {
        if (hasEmptyBody(response, operation.method)) return undefined;
        const raw = await response.text();
        if (!raw) return undefined;
        try {
          return JSON.parse(raw);
        } catch (error) {
          throw new OpenApiParseError(
            response,
            operation.method,
            operation.path,
            error,
          );
        }
      });
    },
  }) as Client<TOperations>;
}

function normalizeBaseUrl(baseUrl: string | URL): string {
  const url = new URL(String(baseUrl).trim());
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new TypeError("baseUrl must use http or https");
  }
  if (url.search || url.hash) {
    throw new TypeError("baseUrl must not contain a query or fragment");
  }
  url.pathname = url.pathname.replace(/\/+$/, "");
  return url.toString().replace(/\/+$/, "");
}

export function formatPath(template: string, values?: Values): string {
  const path = template.replace(/\{([^}]+)\}/g, (_match, name: string) => {
    const value = values?.[name];
    if (
      value === undefined ||
      value === null ||
      value === "" ||
      Array.isArray(value)
    ) {
      throw new TypeError(`Missing path parameter "${name}" for ${template}`);
    }
    return encodeURIComponent(String(value));
  });
  if (path !== template && path.split("/").some(isDotSegment)) {
    throw new TypeError(
      `Path parameters for ${template} must not form a "." or ".." segment`,
    );
  }
  return path.startsWith("/") ? path : `/${path}`;
}

function isDotSegment(segment: string): boolean {
  return /^(?:\.|%2e){1,2}$/i.test(segment);
}

export function formatQuery(values?: Values): string {
  const pairs: string[] = [];
  for (const [name, entry] of Object.entries(values ?? {})) {
    const items: readonly ParameterValue[] = Array.isArray(entry)
      ? entry
      : [entry as ParameterValue];
    for (const value of items) {
      if (value === undefined || value === null) continue;
      pairs.push(
        `${encodeURIComponent(name)}=${encodeURIComponent(String(value))}`,
      );
    }
  }
  return pairs.length ? `?${pairs.join("&")}` : "";
}

function setHeader(
  headers: Record<string, string>,
  name: string,
  value: string,
) {
  const lower = name.toLowerCase();
  for (const key of Object.keys(headers)) {
    if (key.toLowerCase() === lower) delete headers[key];
  }
  headers[name] = value;
}

function mergeHeaders(
  headers: Record<string, string>,
  values: HeaderValues | undefined,
) {
  for (const [name, value] of Object.entries(values ?? {})) {
    if (value !== undefined && value !== null) {
      setHeader(headers, name, String(value));
    }
  }
}

function hasEmptyBody(response: Response, method: string): boolean {
  return (
    response.status === 204 ||
    method === "HEAD" ||
    (response.headers.get("Content-Length") === "0" &&
      !response.headers.get("Transfer-Encoding")?.includes("chunked"))
  );
}

async function readErrorBody(response: Response): Promise<unknown> {
  const raw = await response.text();
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
}

function isAbortError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { name?: unknown }).name === "AbortError"
  );
}

function requestLifecycle(
  source: AbortSignal | undefined,
  timeoutMs: number | undefined,
): { signal?: AbortSignal; timedOut: () => boolean; cleanup: () => void } {
  if (timeoutMs === undefined || timeoutMs === 0) {
    return {
      ...(source ? { signal: source } : {}),
      timedOut: () => false,
      cleanup: () => undefined,
    };
  }
  if (!Number.isFinite(timeoutMs) || timeoutMs < 0) {
    throw new RangeError("timeoutMs must be a finite, non-negative number");
  }
  const controller = new AbortController();
  let elapsed = false;
  const abort = () => controller.abort(source?.reason);
  if (source?.aborted) abort();
  else source?.addEventListener("abort", abort, { once: true });
  const timer = setTimeout(() => {
    elapsed = true;
    controller.abort();
  }, timeoutMs);
  return {
    signal: controller.signal,
    timedOut: () => elapsed,
    cleanup: () => {
      clearTimeout(timer);
      source?.removeEventListener("abort", abort);
    },
  };
}
