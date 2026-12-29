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

export const SIMON_ORDENES = [
  "saltar",
  "sentarse",
  "saludar",
  "bailar",
  "estirarse",
  "girar",
  "cara_susto",
  "cara_feliz",
  "cara_sueno",
] as const;

export type SimonOrden = (typeof SIMON_ORDENES)[number];

export type GrokiJuegoRequest =
  | { juego: "simon"; orden: SimonOrden; equivocarse: boolean }
  | { juego: "trivia"; resultado: "acierto" | "fallo" };

export type GrokiJuegoResult =
  | { ok: true; equivoco?: boolean }
  | { ok: false; reason: "unconfigured" | "unavailable" | "failed" };

export type GrokiTesoroResult =
  | { ok: true; veredicto: "si" | "no" | "no_se"; detalle: string }
  | { ok: false; reason: "unconfigured" | "unavailable" | "failed" };

export type GrokiPedidoTipo = "aviso" | "pedido";

export type GrokiPedidoRequest = {
  tipo: GrokiPedidoTipo;
  texto: string;
};

export type GrokiPedidoResult =
  | { ok: true; estado: "aceptado" | "bloqueado" }
  | {
      ok: false;
      reason: "unconfigured" | "unavailable" | "rate_limited" | "failed";
    };

export type GrokiActividadRequest =
  | { accion: "abrir" }
  | { accion: "estado" }
  | { accion: "unirse"; perfil: string }
  | { accion: "responder"; texto: string }
  | { accion: "salir" };

export type GrokiActividadOk =
  | {
      ok: true;
      estado: "sin_actividad" | "terminada" | "bloqueada" | "perfil_desconocido";
      decir: string;
    }
  | {
      ok: true;
      estado: "abierta";
      decir: string;
      turno: string;
      espera_respuesta: boolean;
    };

export type GrokiActividadResult =
  | GrokiActividadOk
  | {
      ok: false;
      reason: "unconfigured" | "unavailable" | "rate_limited" | "failed";
    };

const GROKI_ACTIVIDAD_DECIR_MAX = 600;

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

export function grokiBridgeTimeoutMs(configuredMs: number): number {
  if (!Number.isFinite(configuredMs) || configuredMs <= 0) {
    return GROKI_BRIDGE_TIMEOUT_MS;
  }
  return Math.min(configuredMs, GROKI_BRIDGE_TIMEOUT_MS);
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

function readPedidoPayload(
  payload: unknown,
  tipo: GrokiPedidoTipo,
): "aceptado" | "bloqueado" | undefined {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return undefined;
  }
  const record = payload as Record<string, unknown>;
  if (record.ok !== true) return undefined;
  if (record.tipo !== tipo) return undefined;
  if (record.estado === "aceptado" || record.estado === "bloqueado") {
    return record.estado;
  }
  return undefined;
}

export async function postGrokiPedido(
  bridge: RobotBridgeConfig | undefined,
  request: GrokiPedidoRequest,
  timeoutMs: number,
  fetchImpl: typeof fetch = fetch,
): Promise<GrokiPedidoResult> {
  if (!bridge) return { ok: false, reason: "unconfigured" };
  const parsed = parseHttpsUrl(bridge.url);
  if (!parsed) return { ok: false, reason: "failed" };

  const requestUrl = new URL("/alexa/pedido", parsed.origin);
  const controller = new AbortController();
  const timer = setTimeout(
    () => controller.abort(),
    grokiBridgeTimeoutMs(timeoutMs),
  );
  try {
    const response = await fetchImpl(requestUrl, {
      method: "POST",
      headers: bridgeHeaders(bridge, true),
      body: JSON.stringify({ tipo: request.tipo, texto: request.texto }),
      redirect: "error",
      signal: controller.signal,
    });
    if (response.status === 429) {
      return { ok: false, reason: "rate_limited" };
    }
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
    const estado = readPedidoPayload(payload, request.tipo);
    if (!estado) return { ok: false, reason: "failed" };
    return { ok: true, estado };
  } catch {
    return { ok: false, reason: "failed" };
  } finally {
    clearTimeout(timer);
  }
}

async function postGrokiJson(
  bridge: RobotBridgeConfig | undefined,
  path: "/alexa/juego" | "/alexa/tesoro",
  body: unknown,
  timeoutMs: number,
  fetchImpl: typeof fetch,
): Promise<
  | { ok: true; payload: unknown }
  | { ok: false; reason: "unconfigured" | "unavailable" | "failed" }
> {
  if (!bridge) return { ok: false, reason: "unconfigured" };
  const parsed = parseHttpsUrl(bridge.url);
  if (!parsed) return { ok: false, reason: "failed" };

  const requestUrl = new URL(path, parsed.origin);
  const controller = new AbortController();
  const timer = setTimeout(
    () => controller.abort(),
    grokiBridgeTimeoutMs(timeoutMs),
  );
  try {
    const response = await fetchImpl(requestUrl, {
      method: "POST",
      headers: bridgeHeaders(bridge, true),
      body: JSON.stringify(body),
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
    return { ok: true, payload: (await response.json()) as unknown };
  } catch {
    return { ok: false, reason: "failed" };
  } finally {
    clearTimeout(timer);
  }
}

function readSimonPayload(
  payload: unknown,
  orden: SimonOrden,
): { ok: true; equivoco: boolean } | undefined {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return undefined;
  }
  const record = payload as Record<string, unknown>;
  if (record.ok !== true) return undefined;
  if (record.juego !== "simon") return undefined;
  if (record.orden !== orden) return undefined;
  if (typeof record.equivoco !== "boolean") return undefined;
  return { ok: true, equivoco: record.equivoco };
}

function readTriviaPayload(
  payload: unknown,
  resultado: "acierto" | "fallo",
): boolean {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return false;
  }
  const record = payload as Record<string, unknown>;
  return (
    record.ok === true &&
    record.juego === "trivia" &&
    record.resultado === resultado
  );
}

function actividadBody(request: GrokiActividadRequest): Record<string, string> {
  switch (request.accion) {
    case "abrir":
    case "estado":
    case "salir":
      return { accion: request.accion };
    case "unirse":
      return { accion: "unirse", perfil: request.perfil };
    case "responder":
      return { accion: "responder", texto: request.texto };
    default: {
      const exhaustive: never = request;
      return exhaustive;
    }
  }
}

function readDecir(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  if (value.length < 1 || value.length > GROKI_ACTIVIDAD_DECIR_MAX) {
    return undefined;
  }
  return value;
}

function readActividadPayload(payload: unknown): GrokiActividadOk | undefined {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return undefined;
  }
  const record = payload as Record<string, unknown>;
  if (record.ok !== true) return undefined;
  const decir = readDecir(record.decir);
  if (!decir) return undefined;
  if (record.estado === "abierta") {
    if (typeof record.turno !== "string") return undefined;
    if (typeof record.espera_respuesta !== "boolean") return undefined;
    return {
      ok: true,
      estado: "abierta",
      decir,
      turno: record.turno,
      espera_respuesta: record.espera_respuesta,
    };
  }
  if (
    record.estado === "sin_actividad" ||
    record.estado === "terminada" ||
    record.estado === "bloqueada" ||
    record.estado === "perfil_desconocido"
  ) {
    return { ok: true, estado: record.estado, decir };
  }
  return undefined;
}

export async function postGrokiActividad(
  bridge: RobotBridgeConfig | undefined,
  request: GrokiActividadRequest,
  timeoutMs: number,
  fetchImpl: typeof fetch = fetch,
): Promise<GrokiActividadResult> {
  if (!bridge) return { ok: false, reason: "unconfigured" };
  const parsed = parseHttpsUrl(bridge.url);
  if (!parsed) return { ok: false, reason: "failed" };

  const requestUrl = new URL("/alexa/actividad", parsed.origin);
  const controller = new AbortController();
  const timer = setTimeout(
    () => controller.abort(),
    grokiBridgeTimeoutMs(timeoutMs),
  );
  try {
    const response = await fetchImpl(requestUrl, {
      method: "POST",
      headers: bridgeHeaders(bridge, true),
      body: JSON.stringify(actividadBody(request)),
      redirect: "error",
      signal: controller.signal,
    });
    if (response.status === 429) {
      return { ok: false, reason: "rate_limited" };
    }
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
    const parsedPayload = readActividadPayload(payload);
    if (!parsedPayload) return { ok: false, reason: "failed" };
    return parsedPayload;
  } catch {
    return { ok: false, reason: "failed" };
  } finally {
    clearTimeout(timer);
  }
}

export async function postGrokiJuego(
  bridge: RobotBridgeConfig | undefined,
  request: GrokiJuegoRequest,
  timeoutMs: number,
  fetchImpl: typeof fetch = fetch,
): Promise<GrokiJuegoResult> {
  const posted = await postGrokiJson(
    bridge,
    "/alexa/juego",
    request,
    timeoutMs,
    fetchImpl,
  );
  if (!posted.ok) return posted;
  if (request.juego === "simon") {
    const parsed = readSimonPayload(posted.payload, request.orden);
    if (!parsed) return { ok: false, reason: "failed" };
    return parsed;
  }
  if (!readTriviaPayload(posted.payload, request.resultado)) {
    return { ok: false, reason: "failed" };
  }
  return { ok: true };
}

export async function postGrokiTesoro(
  bridge: RobotBridgeConfig | undefined,
  pista: string,
  timeoutMs: number,
  fetchImpl: typeof fetch = fetch,
): Promise<GrokiTesoroResult> {
  if (pista.length < 1 || pista.length > 120) {
    return { ok: false, reason: "failed" };
  }
  const posted = await postGrokiJson(
    bridge,
    "/alexa/tesoro",
    { pista },
    timeoutMs,
    fetchImpl,
  );
  if (!posted.ok) return posted;
  const payload = posted.payload;
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return { ok: false, reason: "failed" };
  }
  const record = payload as Record<string, unknown>;
  const veredicto = record.veredicto;
  if (veredicto !== "si" && veredicto !== "no" && veredicto !== "no_se") {
    return { ok: false, reason: "failed" };
  }
  if (typeof record.detalle !== "string") {
    return { ok: false, reason: "failed" };
  }
  return { ok: true, veredicto, detalle: record.detalle };
}
