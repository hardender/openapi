/**
 * The Standard JSON Schema interface (https://standardschema.dev). The spec asks
 * implementers to copy these types instead of depending on a package, so any
 * validator that implements it (Zod 4, Valibot, ArkType, ...) can be passed in.
 */
export interface StandardJSONSchemaV1<Input = unknown, Output = Input> {
  readonly "~standard": StandardJSONSchemaV1.Props<Input, Output>;
}

export declare namespace StandardJSONSchemaV1 {
  export interface Props<Input = unknown, Output = Input> {
    readonly version: 1;
    readonly vendor: string;
    readonly types?:
      { readonly input: Input; readonly output: Output } | undefined;
    readonly jsonSchema: Converter;
  }

  export interface Converter {
    readonly input: (options: Options) => Record<string, unknown>;
    readonly output: (options: Options) => Record<string, unknown>;
  }

  export type Target =
    "draft-2020-12" | "draft-07" | "openapi-3.0" | ({} & string);

  export interface Options {
    readonly target: Target;
    readonly libraryOptions?: Record<string, unknown> | undefined;
  }
}
