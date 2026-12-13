import type { AuthenticatedApiRequest } from "../auth/session";
import { ApiError } from "./http";

export async function fetchPrivateImage(
  request: AuthenticatedApiRequest,
  endpoint: string,
  signal: AbortSignal,
) {
  const { downloadUrl } = await request<{ downloadUrl: string }>(endpoint, {
    signal,
  });
  const response = await fetch(downloadUrl, {
    credentials: "omit",
    cache: "no-store",
    referrerPolicy: "no-referrer",
    signal,
  });
  if (!response.ok) throw new ApiError(response.status);
  return response.blob();
}
