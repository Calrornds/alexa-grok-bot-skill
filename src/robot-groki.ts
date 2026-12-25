import type { RobotBridgeConfig } from "./config.js";
import {
  fetchBridgeAudio,
  isAllowedBridgeAudioUrl,
  type BridgeAudioResult,
} from "./robot-audio.js";
import type { GrokiAccion, GrokiEmocion } from "./groki-comandos.js";

export const GROKI_BRIDGE_TIMEOUT_MS = 7000;

export type GrokiAccionRequest =
  | { accion: GrokiAccion }
  | { accion: "cara"; emocion: GrokiEmocion };

export type GrokiAccionResult =
  | { ok: true }
  | { ok: false; reason: "unconfigured" | "unavailable" | "failed" };

function parseHttpsUrl(value: string): URL | undefined {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:") return undefined;
    if (url.username || url.password) return undefined;
    return url;
  } catch {
    return undefined;
  }
}

export function grokiBridgeTimeoutMs(configuredMs: number): number {
  if (!Number.isFinite(configuredMs) || configuredMs <= 0) {
    return GROKI_BRIDGE_TIMEOUT_MS;
  }
  return Math.min(configuredMs, GROKI_BRIDGE_TIMEOUT_MS);
}

function bridgeHeaders(
  bridge: RobotBridgeConfig,
  jsonBody: boolean,
): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: "application/json",
  };
  if (jsonBody) {
    headers["Content-Type"] = "application/json";
  }
  if (bridge.token) {
    headers.Authorization = `Bearer ${bridge.token}`;
  }
  if (bridge.cfAccessClientId) {
    headers["CF-Access-Client-Id"] = bridge.cfAccessClientId;
  }
  if (bridge.cfAccessClientSecret) {
    headers["CF-Access-Client-Secret"] = bridge.cfAccessClientSecret;
  }
  return headers;
}

export async function fetchGrokiCanciones(
  bridge: RobotBridgeConfig | undefined,
  spokenQuery: string,
  bailar: boolean,
  timeoutMs: number,
  fetchImpl: typeof fetch = fetch,
): Promise<BridgeAudioResult> {
  if (!bailar) {
    return fetchBridgeAudio(
      bridge,
      spokenQuery,
      grokiBridgeTimeoutMs(timeoutMs),
      fetchImpl,
    );
  }
  if (!bridge) return { ok: false, reason: "unconfigured" };
  if (!parseHttpsUrl(bridge.url)) return { ok: false, reason: "rejected" };

  const requestUrl = new URL(bridge.url);
  if (spokenQuery) requestUrl.searchParams.set("q", spokenQuery);
  requestUrl.searchParams.set("bailar", "1");

  const controller = new AbortController();
  const timer = setTimeout(
    () => controller.abort(),
    grokiBridgeTimeoutMs(timeoutMs),
  );
  try {
    const response = await fetchImpl(requestUrl, {
      method: "GET",
      headers: bridgeHeaders(bridge, false),
      redirect: "error",
      signal: controller.signal,
    });
    if (!response.ok) return { ok: false, reason: "unreachable" };
    const payload = (await response.json()) as unknown;
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
      return { ok: false, reason: "rejected" };
    }
    const record = payload as Record<string, unknown>;
    if (typeof record.url !== "string" || !record.url) {
      return { ok: false, reason: "rejected" };
    }
    if (!isAllowedBridgeAudioUrl(record.url, bridge.url)) {
      return { ok: false, reason: "rejected" };
    }
    const token =
      typeof record.token === "string" && record.token
        ? record.token.slice(0, 1024)
        : record.url.slice(0, 1024);
    return { ok: true, audio: { url: record.url, token } };
  } catch {
    return { ok: false, reason: "unreachable" };
  } finally {
    clearTimeout(timer);
  }
}

function accionBody(request: GrokiAccionRequest): Record<string, string> {
  if (request.accion === "cara") {
    return { accion: "cara", emocion: request.emocion };
  }
  return { accion: request.accion };
}

function readAccionPayload(
  payload: unknown,
  request: GrokiAccionRequest,
): boolean {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return false;
  }
  const record = payload as Record<string, unknown>;
  if (record.ok !== true) return false;
  if (record.accion !== request.accion) return false;
  if (request.accion === "cara") {
    return record.emocion === request.emocion;
  }
  return record.emocion === undefined;
}

export async function postGrokiAccion(
  bridge: RobotBridgeConfig | undefined,
  request: GrokiAccionRequest,
  timeoutMs: number,
  fetchImpl: typeof fetch = fetch,
): Promise<GrokiAccionResult> {
  if (!bridge) return { ok: false, reason: "unconfigured" };
  const parsed = parseHttpsUrl(bridge.url);
  if (!parsed) return { ok: false, reason: "failed" };

  const requestUrl = new URL("/alexa/accion", parsed.origin);
  const controller = new AbortController();
  const timer = setTimeout(
    () => controller.abort(),
    grokiBridgeTimeoutMs(timeoutMs),
  );
  try {
    const response = await fetchImpl(requestUrl, {
      method: "POST",
      headers: bridgeHeaders(bridge, true),
      body: JSON.stringify(accionBody(request)),
      redirect: "error",
      signal: controller.signal,
    });
    if (response.status === 503) {
      const payload = (await response.json().catch(() => undefined)) as
        | { error?: string }
        | undefined;
      if (payload?.error === "robot_unavailable") {
        return { ok: false, reason: "unavailable" };
      }
      return { ok: false, reason: "failed" };
    }
    if (!response.ok) return { ok: false, reason: "failed" };
    const payload = (await response.json()) as unknown;
    if (!readAccionPayload(payload, request)) {
      return { ok: false, reason: "failed" };
    }
    return { ok: true };
  } catch {
    return { ok: false, reason: "failed" };
  } finally {
    clearTimeout(timer);
  }
}
