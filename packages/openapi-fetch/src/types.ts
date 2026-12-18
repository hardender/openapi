export type HttpMethod =
  | "GET"
  | "PUT"
  | "POST"
  | "DELETE"
  | "OPTIONS"
  | "HEAD"
  | "PATCH"
  | "TRACE"
  | "QUERY";

/** A fixed method, or (OpenAPI 3.2 `additionalOperations`) any other HTTP method token. */
export type OperationMethod = HttpMethod | (string & {});

export interface Operation<
  TId extends string = string,
  TMethod extends OperationMethod = OperationMethod,
  TPath extends string = string,
> {
  readonly id: TId;
  readonly method: TMethod;
  readonly path: TPath;
}

export type ParameterValue = string | number | boolean | null | undefined;

export type HeaderValues = Readonly<Record<string, ParameterValue>>;

type RequestOptionName =
  | "cache"
  | "credentials"
  | "integrity"
  | "keepalive"
  | "mode"
  | "redirect"
  | "referrer"
  | "referrerPolicy";

export type RequestOptions = Readonly<Pick<RequestInit, RequestOptionName>>;

export type CallOptions = Readonly<{
  signal?: AbortSignal | undefined;
  timeoutMs?: number | undefined;
  cache?: RequestInit["cache"] | null | undefined;
  credentials?: RequestInit["credentials"] | null | undefined;
  integrity?: RequestInit["integrity"] | null | undefined;
  keepalive?: RequestInit["keepalive"] | null | undefined;
  mode?: RequestInit["mode"] | null | undefined;
  redirect?: RequestInit["redirect"] | null | undefined;
  referrer?: RequestInit["referrer"] | null | undefined;
  referrerPolicy?: RequestInit["referrerPolicy"] | null | undefined;
}>;

type ParametersOf<TOperation> = TOperation extends {
  parameters: infer TParameters;
}
  ? TParameters
  : Record<never, never>;

type Absent<TName extends string> = { readonly [K in TName]?: undefined };

type Section<
  TParameters,
  TKey extends string,
  TName extends string,
> = TKey extends keyof TParameters
  ? [NonNullable<TParameters[TKey]>] extends [never]
    ? Absent<TName>
    : Record<never, never> extends Pick<TParameters, TKey>
      ? { readonly [K in TName]?: NonNullable<TParameters[TKey]> }
      : { readonly [K in TName]: NonNullable<TParameters[TKey]> }
  : Absent<TName>;

type HeaderSection<TParameters> = "header" extends keyof TParameters
  ? [NonNullable<TParameters["header"]>] extends [never]
    ? { readonly headers?: HeaderValues }
    : Record<never, never> extends Pick<TParameters, "header">
      ? { readonly headers?: NonNullable<TParameters["header"]> & HeaderValues }
      : { readonly headers: NonNullable<TParameters["header"]> & HeaderValues }
  : { readonly headers?: HeaderValues };

export type PathParameters<TOperation> = Exclude<
  ParametersOf<TOperation> extends { path?: infer TPath } ? TPath : never,
  undefined
>;

export type QueryString<TOperation> = Exclude<
  ParametersOf<TOperation> extends { querystring?: infer TQuery }
    ? TQuery
    : never,
  undefined
>;

export type QueryParameters<TOperation> = Exclude<
  ParametersOf<TOperation> extends { query?: infer TQuery } ? TQuery : never,
  undefined
>;

export type RequestBody<TOperation> = TOperation extends {
  requestBody?: infer TBody;
}
  ? [NonNullable<TBody>] extends [never]
    ? never
    : NonNullable<TBody> extends {
          content: { "application/json": infer TJson };
        }
      ? TJson
      : never
  : never;

type BodySection<TOperation> = [RequestBody<TOperation>] extends [never]
  ? Absent<"body">
  : TOperation extends { requestBody: unknown }
    ? { readonly body: RequestBody<TOperation> }
    : { readonly body?: RequestBody<TOperation> | undefined };

export type RequestInput<TOperation> = Section<
  ParametersOf<TOperation>,
  "path",
  "path"
> &
  Section<ParametersOf<TOperation>, "query", "query"> &
  Section<ParametersOf<TOperation>, "querystring", "querystring"> &
  HeaderSection<ParametersOf<TOperation>> &
  BodySection<TOperation> &
  CallOptions;

export type RequestArgs<TOperation> =
  Record<never, never> extends RequestInput<TOperation>
    ? [input?: RequestInput<TOperation>]
    : [input: RequestInput<TOperation>];

type SuccessStatus =
  200 | 201 | 202 | 203 | 204 | 205 | 206 | 207 | 208 | 226 | "2XX";

type ResponsesOf<TOperation> = TOperation extends {
  responses: infer TResponses;
}
  ? TResponses
  : never;

type JsonContent<TResponse> = TResponse extends {
  content: { "application/json": infer TJson };
}
  ? TJson
  : undefined;

export type ResponseBody<TOperation> = JsonContent<
  ResponsesOf<TOperation>[Extract<keyof ResponsesOf<TOperation>, SuccessStatus>]
>;
