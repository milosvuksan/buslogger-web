import type { CloudUser, Community, JournalVersion, PublicProfile, PublicSettings, Session, SyncMutation, SyncResponse } from "./types";

const API = "/api/pocketbase";

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

async function request<T>(path: string, init: RequestInit & { token?: string } = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body) headers.set("Content-Type", "application/json");
  if (init.token) headers.set("Authorization", init.token);
  let response: Response;
  try {
    response = await fetch(`${API}${path}`, { ...init, headers, cache: "no-store" });
  } catch {
    throw new ApiError(0, "You appear to be offline. Changes are saved on this device and will sync later.");
  }
  const body: unknown = response.status === 204 ? {} : await response.json().catch(() => ({}));
  if (!response.ok) {
    const record = (typeof body === "object" && body !== null ? body : {}) as { message?: string; data?: Record<string, { message?: string }> };
    const field = record.data && Object.entries(record.data)[0];
    const detail = field ? `${field[0].replace(/_/g, " ")}: ${field[1]?.message ?? "invalid"}` : "";
    throw new ApiError(response.status, [record.message || "The server could not complete that request.", detail].filter(Boolean).join(" — "));
  }
  return body as T;
}

const json = (value: unknown) => JSON.stringify(value);

export const signIn = (email: string, password: string) =>
  request<Session>("/api/collections/users/auth-with-password", { method: "POST", body: json({ identity: email, password }) });

export const refreshSession = (token: string) =>
  request<Session>("/api/collections/users/auth-refresh", { method: "POST", token });

export const requestVerification = (email: string) =>
  request<unknown>("/api/collections/users/request-verification", { method: "POST", body: json({ email }) });

export const requestPasswordReset = (email: string) =>
  request<unknown>("/api/collections/users/request-password-reset", { method: "POST", body: json({ email }) });

/** Creates the account and sends the verification email; sync needs a verified address. */
export async function register(input: { email: string; password: string; displayName: string; logDetail: import("./networks").LogDetail }) {
  const user = await request<CloudUser>("/api/collections/users/records", {
    method: "POST",
    body: json({ email: input.email, password: input.password, passwordConfirm: input.password, display_name: input.displayName, logDetail: input.logDetail }),
  });
  await requestVerification(input.email).catch(() => undefined);
  return user;
}

export const sync = (token: string, body: { deviceId: string; platform: "web"; deviceName: string; cursor: number; snapshot?: boolean; mutations: SyncMutation[] }) =>
  request<SyncResponse>("/api/findmybus/sync", { method: "POST", token, body: json({ ...body, supportsNetworks: true }) });

export const history = (token: string, journalId: string) =>
  request<{ page: number; items: JournalVersion[] }>(`/api/findmybus/history/${encodeURIComponent(journalId)}?perPage=50`, { token });

export const restoreVersion = (token: string, versionId: string, deviceId: string) =>
  request<unknown>(`/api/findmybus/history/${encodeURIComponent(versionId)}/restore`, { method: "POST", token, body: json({ deviceId, supportsNetworks: true }) });

export const resolveConflict = (token: string, conflictId: string, choice: "local" | "cloud" | "delete", deviceId: string) =>
  request<{ success: boolean; alreadyResolved?: boolean }>(`/api/findmybus/conflicts/${encodeURIComponent(conflictId)}/resolve`, { method: "POST", token, body: json({ choice, deviceId, supportsNetworks: true }) });

export const community = (networkId = "all") => request<Community>("/api/findmybus/public/profiles?networkId=" + encodeURIComponent(networkId));

export const publicProfile = (username: string, networkId = "all") => request<PublicProfile>(`/api/findmybus/public/profiles/${encodeURIComponent(username)}?networkId=${encodeURIComponent(networkId)}`);

export const loadPublicSettings = (token: string) => request<PublicSettings>("/api/findmybus/public/profile", { token });

export const savePublicSettings = (token: string, payload: PublicSettings) =>
  request<PublicSettings>("/api/findmybus/public/profile", { method: "PATCH", token, body: json(payload) });
