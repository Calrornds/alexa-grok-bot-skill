import type { RobotBridgeConfig } from "./config.js";
import {
  bridgeHeaders,
  fetchBridgeAudio,
  parseHttpsUrl,
  type BridgeAudioResult,
} from "./robot-audio.js";
import type { GrokiAccion, GrokiEmocion } from "./groki-comandos.js";

export { bridgeHeaders, parseHttpsUrl };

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

export const GROKI_PAUSA_TIMEOUT_MS = 1500;
export const GROKI_TURNO_TIMEOUT_MS = 6000;
export const GROKI_TURNO_DECIR_MAX = 600;
export const GROKI_TURNO_SESION_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

export type GrokiTurnoRequest = {
  sesion: string;
  aparato: string;
  texto: string;
};

export type GrokiTurnoResult =
  | { ok: true; decir: string; seguir: boolean; confirmar: boolean }
  | { ok: false; reason: "unconfigured" | "failed" };

export function grokiBridgeTimeoutMs(configuredMs: number): number {
  if (!Number.isFinite(configuredMs) || configuredMs <= 0) {
    return GROKI_BRIDGE_TIMEOUT_MS;
  }
  return Math.min(configuredMs, GROKI_BRIDGE_TIMEOUT_MS);
}

export function grokiPausaTimeoutMs(configuredMs: number): number {
  if (!Number.isFinite(configuredMs) || configuredMs <= 0) {
    return GROKI_PAUSA_TIMEOUT_MS;
  }
  return Math.min(configuredMs, GROKI_PAUSA_TIMEOUT_MS);
}

export async function fetchGrokiCanciones(
  bridge: RobotBridgeConfig | undefined,
  spokenQuery: string,
  bailar: boolean,
  timeoutMs: number,
  fetchImpl: typeof fetch = fetch,
): Promise<BridgeAudioResult> {
  return fetchBridgeAudio(
    bridge,
    spokenQuery,
    grokiBridgeTimeoutMs(timeoutMs),
    fetchImpl,
    { bailar },
  );
}

type GrokiBridgePostFailure = {
  ok: false;
  reason: "unconfigured" | "unavailable" | "rate_limited" | "failed";
};

export async function postGrokiBridge(
  bridge: RobotBridgeConfig | undefined,
  path: string,
  body: unknown,
  timeoutMs: number,
  fetchImpl: typeof fetch,
  options: { rateLimited?: boolean; unavailableOn503?: boolean } = {},
): Promise<{ ok: true; payload: unknown } | GrokiBridgePostFailure> {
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
    if (options.rateLimited && response.status === 429) {
      return { ok: false, reason: "rate_limited" };
    }
    if (options.unavailableOn503 && response.status === 503) {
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
  const posted = await postGrokiBridge(
    bridge,
    "/alexa/accion",
    accionBody(request),
    timeoutMs,
    fetchImpl,
    { unavailableOn503: true },
  );
  if (!posted.ok) {
    switch (posted.reason) {
      case "unconfigured":
        return { ok: false, reason: "unconfigured" };
      case "unavailable":
        return { ok: false, reason: "unavailable" };
      case "failed":
      case "rate_limited":
        return { ok: false, reason: "failed" };
      default: {
        const exhaustive: never = posted.reason;
        return exhaustive;
      }
    }
  }
  if (!readAccionPayload(posted.payload, request)) {
    return { ok: false, reason: "failed" };
  }
  return { ok: true };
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

const GROKI_TURNO_RESPONSE_KEYS = [
  "ok",
  "decir",
  "seguir",
  "confirmar",
] as const;

function readTurnoPayload(
  payload: unknown,
): { decir: string; seguir: boolean; confirmar: boolean } | undefined {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return undefined;
  }
  const record = payload as Record<string, unknown>;
  const keys = Object.keys(record);
  if (keys.length !== GROKI_TURNO_RESPONSE_KEYS.length) return undefined;
  if (GROKI_TURNO_RESPONSE_KEYS.some((key) => !(key in record))) {
    return undefined;
  }
  if (record.ok !== true) return undefined;
  if (typeof record.decir !== "string") return undefined;
  if (record.decir.length < 1 || record.decir.length > GROKI_TURNO_DECIR_MAX) {
    return undefined;
  }
  if (typeof record.seguir !== "boolean") return undefined;
  if (typeof record.confirmar !== "boolean") return undefined;
  return {
    decir: record.decir,
    seguir: record.seguir,
    confirmar: record.confirmar,
  };
}

export function grokiTurnoTimeoutMs(
  configuredMs: number,
  remainingMs: number,
): number {
  const configured =
    Number.isFinite(configuredMs) && configuredMs > 0
      ? configuredMs
      : GROKI_TURNO_TIMEOUT_MS;
  return Math.max(
    1,
    Math.min(GROKI_TURNO_TIMEOUT_MS, configured, remainingMs),
  );
}

export async function postGrokiTurno(
  bridge: RobotBridgeConfig | undefined,
  request: GrokiTurnoRequest,
  timeoutMs: number,
  fetchImpl: typeof fetch = fetch,
): Promise<GrokiTurnoResult> {
  if (!GROKI_TURNO_SESION_PATTERN.test(request.sesion)) {
    return { ok: false, reason: "failed" };
  }
  if (request.aparato.length < 1 || request.aparato.length > 256) {
    return { ok: false, reason: "failed" };
  }
  const texto = request.texto.trim();
  if (texto.length < 1 || texto.length > 240) {
    return { ok: false, reason: "failed" };
  }
  const posted = await postGrokiBridge(
    bridge,
    "/alexa/turno",
    {
      sesion: request.sesion,
      aparato: request.aparato,
      texto,
    },
    grokiTurnoTimeoutMs(timeoutMs, timeoutMs),
    fetchImpl,
    { rateLimited: true },
  );
  if (!posted.ok) {
    return {
      ok: false,
      reason: posted.reason === "unconfigured" ? "unconfigured" : "failed",
    };
  }
  const parsed = readTurnoPayload(posted.payload);
  if (!parsed) return { ok: false, reason: "failed" };
  return { ok: true, ...parsed };
}

export async function postGrokiPedido(
  bridge: RobotBridgeConfig | undefined,
  request: GrokiPedidoRequest,
  timeoutMs: number,
  fetchImpl: typeof fetch = fetch,
): Promise<GrokiPedidoResult> {
  const posted = await postGrokiBridge(
    bridge,
    "/alexa/pedido",
    { tipo: request.tipo, texto: request.texto },
    timeoutMs,
    fetchImpl,
    { rateLimited: true, unavailableOn503: true },
  );
  if (!posted.ok) return posted;
  const estado = readPedidoPayload(posted.payload, request.tipo);
  if (!estado) return { ok: false, reason: "failed" };
  return { ok: true, estado };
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
  const posted = await postGrokiBridge(
    bridge,
    path,
    body,
    timeoutMs,
    fetchImpl,
    { unavailableOn503: true },
  );
  if (!posted.ok) {
    switch (posted.reason) {
      case "unconfigured":
        return { ok: false, reason: "unconfigured" };
      case "unavailable":
        return { ok: false, reason: "unavailable" };
      case "failed":
      case "rate_limited":
        return { ok: false, reason: "failed" };
      default: {
        const exhaustive: never = posted.reason;
        return exhaustive;
      }
    }
  }
  return posted;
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
  const posted = await postGrokiBridge(
    bridge,
    "/alexa/actividad",
    actividadBody(request),
    timeoutMs,
    fetchImpl,
    { rateLimited: true, unavailableOn503: true },
  );
  if (!posted.ok) return posted;
  const parsedPayload = readActividadPayload(posted.payload);
  if (!parsedPayload) return { ok: false, reason: "failed" };
  return parsedPayload;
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

export type GrokiPausaJuego = {
  tipo: "juego";
  juego: "simon" | "trivia" | "tesoro";
  turno: number;
  puntaje: number;
  pista: string;
};

export type GrokiPausaActividad = {
  tipo: "actividad";
  espera: "respuesta" | "nombre";
};

export type GrokiPausa = GrokiPausaJuego | GrokiPausaActividad;

export type GrokiPausaRequest =
  | { accion: "guardar"; aparato: string; pausa: GrokiPausa }
  | { accion: "leer"; aparato: string }
  | { accion: "borrar"; aparato: string };

export type GrokiPausaResult =
  | { ok: true; pausa: GrokiPausa | null }
  | { ok: false; reason: "unconfigured" | "failed" };

function isNonNegInt(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

function readPausa(value: unknown): GrokiPausa | null | undefined {
  if (value === null) return null;
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record);
  if (record.tipo === "juego") {
    if (keys.length !== 5) return undefined;
    if (
      record.juego !== "simon" &&
      record.juego !== "trivia" &&
      record.juego !== "tesoro"
    ) {
      return undefined;
    }
    if (!isNonNegInt(record.turno) || !isNonNegInt(record.puntaje)) {
      return undefined;
    }
    if (typeof record.pista !== "string" || record.pista.length > 240) {
      return undefined;
    }
    return {
      tipo: "juego",
      juego: record.juego,
      turno: record.turno,
      puntaje: record.puntaje,
      pista: record.pista,
    };
  }
  if (record.tipo === "actividad") {
    if (keys.length !== 2) return undefined;
    if (record.espera !== "respuesta" && record.espera !== "nombre") {
      return undefined;
    }
    return { tipo: "actividad", espera: record.espera };
  }
  return undefined;
}

function pausaBody(request: GrokiPausaRequest): Record<string, unknown> {
  switch (request.accion) {
    case "guardar":
      return {
        accion: "guardar",
        aparato: request.aparato,
        pausa: request.pausa,
      };
    case "leer":
      return { accion: "leer", aparato: request.aparato };
    case "borrar":
      return { accion: "borrar", aparato: request.aparato };
    default: {
      const exhaustive: never = request;
      return exhaustive;
    }
  }
}

export async function postGrokiPausa(
  bridge: RobotBridgeConfig | undefined,
  request: GrokiPausaRequest,
  timeoutMs: number,
  fetchImpl: typeof fetch = fetch,
): Promise<GrokiPausaResult> {
  if (request.aparato.length < 1 || request.aparato.length > 256) {
    return { ok: false, reason: "failed" };
  }
  const posted = await postGrokiBridge(
    bridge,
    "/alexa/pausa",
    pausaBody(request),
    grokiPausaTimeoutMs(timeoutMs),
    fetchImpl,
  );
  if (!posted.ok) {
    return {
      ok: false,
      reason: posted.reason === "unconfigured" ? "unconfigured" : "failed",
    };
  }
  if (!posted.payload || typeof posted.payload !== "object" || Array.isArray(posted.payload)) {
    return { ok: false, reason: "failed" };
  }
  const record = posted.payload as Record<string, unknown>;
  if (record.ok !== true) return { ok: false, reason: "failed" };
  if (request.accion === "leer") {
    const pausa = readPausa(record.pausa);
    if (pausa === undefined) return { ok: false, reason: "failed" };
    return { ok: true, pausa };
  }
  return { ok: true, pausa: null };
}
