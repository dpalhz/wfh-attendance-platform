import { readFileSync } from "node:fs";
import react from "@vitejs/plugin-react";
import { parse } from "ini";
import { defineConfig } from "vite";

const { web } = parse(
  readFileSync(new URL("./config.ini", import.meta.url), "utf8"),
) as { web?: { host?: unknown; port?: unknown } };
const host = web?.host;
const port = typeof web?.port === "string" ? Number(web.port) : NaN;
if (
  typeof host !== "string" ||
  !host.trim() ||
  !Number.isInteger(port) ||
  port < 1 ||
  port > 65535
) {
  throw new Error("Set a valid [web] host and port in config.ini");
}

export default defineConfig({
  plugins: [react()],
  server: { host: host.trim(), port },
});
