import { readFileSync } from "node:fs";
import react from "@vitejs/plugin-react";
import { parse } from "ini";
import { defineConfig } from "vite";

const { web, attendance, corrections } = parse(
  readFileSync(new URL("./config.ini", import.meta.url), "utf8"),
) as {
  web?: { host?: unknown; port?: unknown; api_url?: unknown };
  attendance?: Record<string, unknown>;
  corrections?: Record<string, unknown>;
};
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

const timezone =
  typeof attendance?.timezone === "string" ? attendance.timezone.trim() : "";
const photoMaxEdge = Number(attendance?.photo_max_edge);
const jpegQuality = Number(attendance?.jpeg_quality);
const uploadTimeoutMs = Number(attendance?.upload_timeout_ms);
if (
  !timezone ||
  !Number.isInteger(photoMaxEdge) ||
  photoMaxEdge < 1 ||
  !(jpegQuality > 0 && jpegQuality <= 1) ||
  !Number.isInteger(uploadTimeoutMs) ||
  uploadTimeoutMs < 1
) {
  throw new Error("Set valid [attendance] settings in config.ini");
}
new Intl.DateTimeFormat("id-ID", { timeZone: timezone });
const evidenceMaxBytes = Number(corrections?.evidence_max_bytes);
if (
  !Number.isInteger(evidenceMaxBytes) ||
  evidenceMaxBytes < 1 ||
  evidenceMaxBytes > 1_048_576
) {
  throw new Error("Set a valid [corrections] evidence_max_bytes in config.ini");
}

export default defineConfig({
  plugins: [react()],
  define: {
    __API_URL__: JSON.stringify(apiUrl.replace(/\/+$/, "")),
    __CORRECTION_EVIDENCE_MAX_BYTES__: JSON.stringify(evidenceMaxBytes),
    __ATTENDANCE_CONFIG__: JSON.stringify({
      timezone,
      photoMaxEdge,
      jpegQuality,
      uploadTimeoutMs,
    }),
  },
  server: { host: host.trim(), port },
});
