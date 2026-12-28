import type { RobotBridgeConfig } from "./config.js";
import { foldSpoken } from "./groki-comandos.js";
import {
  bridgeHeaders,
  grokiBridgeTimeoutMs,
  parseHttpsUrl,
} from "./robot-groki.js";

export const GROKI_CUENTO_RESPUESTA_MAX = 500;
export const GROKI_CUENTO_NINO_MAX = 40;

export type GrokiCuentoPedido = "normal" | "princesas" | "phoebe";

export type GrokiCuentoEstado =
  | "en_curso"
  | "completo"
  | "pausado"
  | "preguntar_repetir"
  | "sin_biblioteca";

export type GrokiCuentoRequest =
  | {
      accion: "iniciar";
      pedido: GrokiCuentoPedido;
      repetir: boolean;
      nino?: string;
    }
  | {
      accion: "seguir";
      sesion: string;
      respuesta: string;
      silencio: boolean;
      nino?: string;
    }
  | {
      accion: "pausar";
      sesion: string;
      nino?: string;
    };

export type GrokiCuentoOk = {
  ok: true;
  sesion: string;
  texto: string;
  escuchar: boolean;
  fin: boolean;
  estado: GrokiCuentoEstado;
  parte: 1 | 2 | 3;
};

export type GrokiCuentoResult =
  | GrokiCuentoOk
  | { ok: false; reason: "unconfigured" | "failed" };

const RESPONSE_KEYS = [
  "ok",
  "sesion",
  "texto",
  "escuchar",
  "fin",
  "estado",
  "parte",
] as const;

const ESTADOS = new Set<GrokiCuentoEstado>([
  "en_curso",
  "completo",
  "pausado",
  "preguntar_repetir",
  "sin_biblioteca",
]);

export function writtenCuentoPedido(
  spoken: string,
): GrokiCuentoPedido | undefined {
  const folded = foldSpoken(spoken);
  if (!/\b(?:nemo|thitos|phoebe|cortito|princesas?)\b/.test(folded)) {
    return undefined;
  }
  if (/\bprincesas?\b/.test(folded)) return "princesas";
  if (/\bphoebe\b/.test(folded) || /\bcortito\b/.test(folded)) return "phoebe";
  return "normal";
}

export function writtenCuentoRepetir(spoken: string): boolean {
  return /\b(?:repetir|repite|repiteme|otra vez|de nuevo)\b/.test(
    foldSpoken(spoken),
  );
}

export function preguntaFromTexto(texto: string): string {
  const parts = texto
    .split(/(?<=[.!?])\s+/)
    .map((part) => part.trim())
    .filter(Boolean);
  for (let index = parts.length - 1; index >= 0; index -= 1) {
    const part = parts[index];
    if (part?.includes("?")) return part;
  }
  return parts[parts.length - 1] ?? texto;
}

function ninoField(nino: string | undefined): { nino: string } | undefined {
  if (nino === undefined) return undefined;
  return { nino: nino.slice(0, GROKI_CUENTO_NINO_MAX) };
}

function cuentoBody(request: GrokiCuentoRequest): Record<string, unknown> {
  const nino = ninoField(request.nino);
  switch (request.accion) {
    case "iniciar":
      return {
        accion: "iniciar",
        pedido: request.pedido,
        repetir: request.repetir,
        ...nino,
      };
    case "seguir":
      return {
        accion: "seguir",
        sesion: request.sesion,
        respuesta: request.respuesta.slice(0, GROKI_CUENTO_RESPUESTA_MAX),
        silencio: request.silencio,
        ...nino,
      };
    case "pausar":
      return {
        accion: "pausar",
        sesion: request.sesion,
        ...nino,
      };
    default: {
      const exhaustive: never = request;
      return exhaustive;
    }
  }
}

function readCuentoPayload(payload: unknown): GrokiCuentoOk | undefined {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return undefined;
  }
  const record = payload as Record<string, unknown>;
  const keys = Object.keys(record);
  if (keys.length !== RESPONSE_KEYS.length) return undefined;
  if (RESPONSE_KEYS.some((key) => !(key in record))) return undefined;
  if (record.ok !== true) return undefined;
  if (typeof record.sesion !== "string") return undefined;
  if (typeof record.texto !== "string" || record.texto.length < 1) {
    return undefined;
  }
  if (typeof record.escuchar !== "boolean") return undefined;
  if (typeof record.fin !== "boolean") return undefined;
  if (
    typeof record.estado !== "string" ||
    !ESTADOS.has(record.estado as GrokiCuentoEstado)
  ) {
    return undefined;
  }
  if (record.parte !== 1 && record.parte !== 2 && record.parte !== 3) {
    return undefined;
  }
  if (record.escuchar && !record.fin && record.sesion.length < 1) {
    return undefined;
  }
  return {
    ok: true,
    sesion: record.sesion,
    texto: record.texto,
    escuchar: record.escuchar,
    fin: record.fin,
    estado: record.estado as GrokiCuentoEstado,
    parte: record.parte,
  };
}

export async function postGrokiCuento(
  bridge: RobotBridgeConfig | undefined,
  request: GrokiCuentoRequest,
  timeoutMs: number,
  fetchImpl: typeof fetch = fetch,
): Promise<GrokiCuentoResult> {
  if (!bridge) return { ok: false, reason: "unconfigured" };
  const parsed = parseHttpsUrl(bridge.url);
  if (!parsed) return { ok: false, reason: "failed" };
  if (request.accion !== "iniciar" && request.sesion.length < 1) {
    return { ok: false, reason: "failed" };
  }

  const requestUrl = new URL("/alexa/cuento", parsed.origin);
  const controller = new AbortController();
  const timer = setTimeout(
    () => controller.abort(),
    grokiBridgeTimeoutMs(timeoutMs),
  );
  try {
    const response = await fetchImpl(requestUrl, {
      method: "POST",
      headers: bridgeHeaders(bridge, true),
      body: JSON.stringify(cuentoBody(request)),
      redirect: "error",
      signal: controller.signal,
    });
    if (!response.ok) return { ok: false, reason: "failed" };
    const payload = (await response.json()) as unknown;
    const parsedPayload = readCuentoPayload(payload);
    if (!parsedPayload) return { ok: false, reason: "failed" };
    return parsedPayload;
  } catch {
    return { ok: false, reason: "failed" };
  } finally {
    clearTimeout(timer);
  }
}
