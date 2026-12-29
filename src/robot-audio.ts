import type { RobotBridgeConfig } from "./config.js";

export type BridgeAudio = {
  url: string;
  token: string;
};

export type BridgeAudioResult =
  | { ok: true; audio: BridgeAudio }
  | { ok: false; reason: "unconfigured" | "unreachable" | "rejected" };

export function parseHttpsUrl(value: string): URL | undefined {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:") return undefined;
    if (url.username || url.password) return undefined;
    return url;
  } catch {
    return undefined;
  }
}

export function bridgeOrigin(bridgeUrl: string): string | undefined {
  return parseHttpsUrl(bridgeUrl)?.origin;
}

export function isAllowedBridgeAudioUrl(
  candidate: string,
  bridgeUrl: string,
): boolean {
  const audio = parseHttpsUrl(candidate);
  const origin = bridgeOrigin(bridgeUrl);
  if (!audio || !origin) return false;
  return audio.origin === origin;
}

export function bridgeHeaders(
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

function readBridgePayload(payload: unknown): BridgeAudio | undefined {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return undefined;
  }
  const record = payload as Record<string, unknown>;
  if (typeof record.url !== "string" || !record.url) return undefined;
  const token =
    typeof record.token === "string" && record.token
      ? record.token.slice(0, 1024)
      : record.url.slice(0, 1024);
  return { url: record.url, token };
}

export async function fetchBridgeAudio(
  bridge: RobotBridgeConfig | undefined,
  spokenQuery: string,
  timeoutMs: number,
  fetchImpl: typeof fetch = fetch,
  options: { bailar?: boolean } = {},
): Promise<BridgeAudioResult> {
  if (!bridge) return { ok: false, reason: "unconfigured" };
  if (!parseHttpsUrl(bridge.url)) return { ok: false, reason: "rejected" };

  const requestUrl = new URL(bridge.url);
  if (spokenQuery) requestUrl.searchParams.set("q", spokenQuery);
  if (options.bailar) requestUrl.searchParams.set("bailar", "1");

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(requestUrl, {
      method: "GET",
      headers: bridgeHeaders(bridge, false),
      redirect: "error",
      signal: controller.signal,
    });
    if (!response.ok) return { ok: false, reason: "unreachable" };
    const payload = (await response.json()) as unknown;
    const audio = readBridgePayload(payload);
    if (!audio) return { ok: false, reason: "rejected" };
    if (!isAllowedBridgeAudioUrl(audio.url, bridge.url)) {
      return { ok: false, reason: "rejected" };
    }
    return { ok: true, audio };
  } catch {
    return { ok: false, reason: "unreachable" };
  } finally {
    clearTimeout(timer);
  }
}

export async function resumeBridgeAudio(
  bridge: RobotBridgeConfig | undefined,
  token: string | undefined,
  offset: number,
  timeoutMs: number,
): Promise<
  | { ok: true; url: string; token: string; offset: number }
  | { ok: false }
> {
  const bridgeUrl = bridge?.url;
  if (token && bridgeUrl && isAllowedBridgeAudioUrl(token, bridgeUrl)) {
    return { ok: true, url: token, token, offset };
  }
  const fetched = await fetchBridgeAudio(bridge, "", timeoutMs);
  if (fetched.ok) {
    return {
      ok: true,
      url: fetched.audio.url,
      token: fetched.audio.url,
      offset,
    };
  }
  return { ok: false };
}
