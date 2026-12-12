import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parse } from "ini";

function record(value: unknown): Record<string, unknown> {
  if (typeof value === "object" && value !== null && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }

  return {};
}

export function loadConfig(compiledDirectory: string) {
  const path = resolve(compiledDirectory, "../config.ini");
  const data = record(parse(readFileSync(path, "utf8")));

  function required(section: string, key: string): string {
    const value = record(data[section])[key];
    if (typeof value !== "string" || value.trim() === "") {
      throw new Error(`Missing [${section}] ${key} in ${path}`);
    }

    return value.trim();
  }

  function positiveInteger(
    section: string,
    key: string,
    max = Number.MAX_SAFE_INTEGER,
  ): number {
    const rawValue = required(section, key);
    const value = Number(rawValue);
    if (
      !/^\d+$/.test(rawValue) ||
      !Number.isSafeInteger(value) ||
      value < 1 ||
      value > max
    ) {
      throw new Error(`Invalid [${section}] ${key} in ${path}`);
    }

    return value;
  }

  function boolean(section: string, key: string): boolean {
    const value = record(data[section])[key];
    if (typeof value !== "boolean") {
      throw new Error(`Invalid [${section}] ${key} in ${path}`);
    }

    return value;
  }

  return { required, positiveInteger, boolean };
}
