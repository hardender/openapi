#!/usr/bin/env node
import { readFile, writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { generateTypes } from "./index.ts";

const usage = `Usage: openapi-import <document.json | url> [options]

Options:
  -o, --output <file>   Write the declarations to a file instead of stdout
      --alphabetize     Sort paths, properties, responses and parameters
      --export-type     Emit root declarations as type aliases
      --header <text>   Prepend a line of text (for example a generated-file notice)
      --check           Exit with an error if --output is missing or out of date, without writing it
  -h, --help            Show this message`;

async function load(source: string): Promise<unknown> {
  if (/^https?:\/\//.test(source)) {
    const response = await fetch(source, {
      headers: { accept: "application/json" },
    });
    if (!response.ok)
      throw new Error(`${source} responded with ${response.status}`);
    return response.json();
  }
  return JSON.parse(await readFile(source, "utf8"));
}

async function main(): Promise<void> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      output: { type: "string", short: "o" },
      alphabetize: { type: "boolean", default: false },
      "export-type": { type: "boolean", default: false },
      header: { type: "string" },
      check: { type: "boolean", default: false },
      help: { type: "boolean", short: "h", default: false },
    },
  });
  const source = positionals[0];
  if (values.help || !source) {
    process.stdout.write(`${usage}\n`);
    process.exitCode = values.help ? 0 : 1;
    return;
  }
  const declarations = generateTypes(await load(source), {
    alphabetize: values.alphabetize,
    exportType: values["export-type"],
  });
  const output = values.header
    ? `${values.header}\n\n${declarations}`
    : declarations;
  if (values.check) {
    if (!values.output) throw new Error("--check needs --output");
    const current = await readFile(values.output, "utf8").catch(
      () => undefined,
    );
    if (current !== output) {
      process.stderr.write(
        `${values.output} is out of date. Run openapi-import without --check to update it.\n`,
      );
      process.exitCode = 1;
    }
    return;
  }
  if (values.output) await writeFile(values.output, output, "utf8");
  else process.stdout.write(output);
}

main().catch((error: unknown) => {
  process.stderr.write(
    `${error instanceof Error ? error.message : String(error)}\n`,
  );
  process.exitCode = 1;
});
