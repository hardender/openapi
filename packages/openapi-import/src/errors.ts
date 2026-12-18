export class UnsupportedSchemaError extends Error {
  public readonly pointer: string;

  public constructor(message: string, pointer: string) {
    super(`${message} at ${pointer}`);
    this.name = "UnsupportedSchemaError";
    this.pointer = pointer;
  }
}
