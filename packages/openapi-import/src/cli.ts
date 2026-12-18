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
  if (values.output) await writeFile(values.output, output, "utf8");
  else process.stdout.write(output);
}

main().catch((error: unknown) => {
  process.stderr.write(
    `${error instanceof Error ? error.message : String(error)}\n`,
  );
  process.exitCode = 1;
});
