export class OpenApiFetchError extends Error {
  readonly method: string;
  readonly path: string;

  constructor(
    message: string,
    method: string,
    path: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = "OpenApiFetchError";
    this.method = method;
    this.path = path;
  }
}

export class OpenApiResponseError extends OpenApiFetchError {
  readonly status: number;
  readonly body: unknown;
  readonly response: Response;

  constructor(response: Response, body: unknown, method: string, path: string) {
    super(
      `${method} ${path} failed with status ${response.status}`,
      method,
      path,
    );
    this.name = "OpenApiResponseError";
    this.status = response.status;
    this.body = body;
    this.response = response;
  }
}

export class OpenApiParseError extends OpenApiFetchError {
  readonly status: number;
  readonly response: Response;

  constructor(
    response: Response,
    method: string,
    path: string,
    cause: unknown,
  ) {
    super(
      `${method} ${path} returned a body that is not valid JSON`,
      method,
      path,
      {
        cause,
      },
    );
    this.name = "OpenApiParseError";
    this.status = response.status;
    this.response = response;
  }
}

export class OpenApiTimeoutError extends OpenApiFetchError {
  readonly timeoutMs: number;

  constructor(timeoutMs: number, method: string, path: string) {
    super(`${method} ${path} timed out after ${timeoutMs} ms`, method, path);
    this.name = "OpenApiTimeoutError";
    this.timeoutMs = timeoutMs;
  }
}

export class OpenApiNetworkError extends OpenApiFetchError {
  constructor(method: string, path: string, cause: unknown) {
    super(`${method} ${path} could not be completed`, method, path, { cause });
    this.name = "OpenApiNetworkError";
  }
}
