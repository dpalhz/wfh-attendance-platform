declare const __API_URL__: string;

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code?: string,
  ) {
    super(`API request failed (${status})`);
  }
}

export interface ApiOptions {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: object;
  headers?: Record<string, string>;
  signal?: AbortSignal;
  token?: string;
}

export async function api<T>(
  path: string,
  options: ApiOptions = {},
): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.token) {
    headers.set("Authorization", `Bearer ${options.token}`);
  }
  if (options.body) {
    headers.set("Content-Type", "application/json");
  }
  const response = await fetch(`${__API_URL__}${path}`, {
    method: options.method,
    signal: options.signal,
    credentials: "include",
    headers,
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  if (!response.ok) {
    const payload = (await response.json().catch(() => undefined)) as
      { code?: string } | undefined;
    throw new ApiError(response.status, payload?.code);
  }
  if (response.status === 204) {
    return undefined as T;
  }
  return (await response.json()) as T;
}

export function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof ApiError) {
    if (error.status === 403)
      return "Kamu tidak memiliki akses untuk tindakan ini.";
    if (error.status === 404) return "Data yang diminta tidak ditemukan.";
    if (error.status === 429)
      return "Terlalu banyak percobaan. Tunggu sebentar lalu coba lagi.";
    if (error.status === 503 || error.status === 504) {
      return "Layanan sedang tidak tersedia. Coba lagi sebentar lagi.";
    }
  }
  if (error instanceof TypeError)
    return "Koneksi ke server gagal. Periksa koneksi lalu coba lagi.";
  return fallback;
}
