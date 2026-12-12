import { readFileSync } from "node:fs";
import react from "@vitejs/plugin-react";
import { parse } from "ini";
import { defineConfig } from "vite";

const { web } = parse(
  readFileSync(new URL("./config.ini", import.meta.url), "utf8"),
) as { web?: { host?: unknown; port?: unknown; api_url?: unknown } };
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
const apiUrl = typeof web?.api_url === "string" ? web.api_url.trim() : "";
if (!/^https?:\/\//i.test(apiUrl)) {
  throw new Error("Set a valid [web] api_url in config.ini");
}

export default defineConfig({
  plugins: [react()],
  define: { __API_URL__: JSON.stringify(apiUrl.replace(/\/+$/, "")) },
  server: { host: host.trim(), port },
});
