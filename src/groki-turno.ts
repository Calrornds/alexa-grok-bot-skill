import {
  speechSkillResponse,
  stopSkillResponse,
  type SkillEnvelope,
} from "./speech.js";

export const GROKI_CONVERSACION_ATTR = "grokiConversacionSesion";
export const GROKI_TURNO_TEXTO_MAX = 240;
export const GROKI_TURNO_TIMEOUT_MS = 6000;

export const GROKI_TURNO_SPEECH = {
  ask: "¿Qué hago?",
  tooLong: "Eso es muy largo. Dilo más corto.",
  wait: "El puente no me respondió. Di sigue para ver si ya está.",
  noDevice: "No pude abrir la conversación.",
} as const;

const SESION_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

const EXIT_INTENTS = new Set([
  "GrokiCuentoIntent",
  "GrokiSimonIntent",
  "GrokiTriviaIntent",
  "GrokiTesoroIntent",
  "GrokiJukeboxIntent",
  "GrokiActividadIntent",
]);

const CLOSE_INTENTS = new Set([
  "AMAZON.StopIntent",
  "AMAZON.CancelIntent",
  "AMAZON.PauseIntent",
]);

const FIXED_TEXTO: Record<string, string> = {
  "AMAZON.YesIntent": "sí",
  "AMAZON.NoIntent": "no",
  "AMAZON.ResumeIntent": "sigue",
  GrokiSaludarIntent: "saluda",
  GrokiBailarIntent: "baila",
  GrokiSentarseIntent: "sientate",
  GrokiFotoIntent: "enciende la cámara",
  GrokiDormirIntent: "vete a dormir",
  GrokiDespertarIntent: "despierta al robot",
  GrokiMisionIntent: "enciende el laser",
  GrokiCaraIntent: "pon cara",
  GrokiAvisoIntent: "dile a groki que diga",
};

export type GrokiTurnoSlot = {
  name?: string;
  value?: string;
};

export type GrokiConversacionTurno =
  | { kind: "close" }
  | { kind: "exit" }
  | { kind: "reask" }
  | { kind: "texto"; texto: string };

export type GrokiTurnoOk = {
  ok: true;
  decir: string;
  seguir: boolean;
  confirmar: boolean;
};

export function createGrokiConversacionSesion(): string {
  return crypto.randomUUID();
}

export function isGrokiConversacionSesion(value: unknown): value is string {
  return typeof value === "string" && SESION_PATTERN.test(value);
}

export function readGrokiConversacionSesion(
  attributes: Record<string, unknown> | undefined,
): string | undefined {
  const sesion = attributes?.[GROKI_CONVERSACION_ATTR];
  if (!isGrokiConversacionSesion(sesion)) return undefined;
  return sesion;
}

export function dropGrokiConversacionAttributes(
  attributes: Record<string, unknown> | undefined,
): Record<string, unknown> | undefined {
  if (!attributes) return undefined;
  const next = { ...attributes };
  delete next[GROKI_CONVERSACION_ATTR];
  return next;
}

function slotTexto(
  slots: Record<string, GrokiTurnoSlot | undefined> | undefined,
  name: string,
): string {
  return slots?.[name]?.value?.trim() ?? "";
}

export function conversacionTurnoFromIntent(
  intentName: string,
  slots: Record<string, GrokiTurnoSlot | undefined> | undefined,
): GrokiConversacionTurno {
  if (CLOSE_INTENTS.has(intentName)) return { kind: "close" };
  if (EXIT_INTENTS.has(intentName)) return { kind: "exit" };
  const fixed = FIXED_TEXTO[intentName];
  if (fixed) return { kind: "texto", texto: fixed };
  if (intentName === "GrokiCaptureIntent") {
    const texto = slotTexto(slots, "SearchQuery");
    if (!texto) return { kind: "reask" };
    return { kind: "texto", texto };
  }
  if (intentName === "GrokiPedidoIntent") {
    const texto = slotTexto(slots, "pedido");
    if (!texto) return { kind: "reask" };
    return { kind: "texto", texto };
  }
  if (intentName === "GrokiActividadResponderIntent") {
    const texto = slotTexto(slots, "respuesta");
    if (!texto) return { kind: "reask" };
    return { kind: "texto", texto };
  }
  if (intentName === "GrokiActividadUnirseIntent") {
    const perfil = slotTexto(slots, "perfil");
    if (!perfil) return { kind: "reask" };
    return { kind: "texto", texto: `soy ${perfil}` };
  }
  return { kind: "reask" };
}

export function keepGrokiConversacion(
  sesion: string,
  speech: string,
): SkillEnvelope {
  const envelope = speechSkillResponse(speech, {
    endSession: false,
    reprompt: GROKI_TURNO_SPEECH.ask,
  });
  envelope.sessionAttributes = { [GROKI_CONVERSACION_ATTR]: sesion };
  return envelope;
}

export function closeGrokiConversacion(): SkillEnvelope {
  return stopSkillResponse();
}

export function speakGrokiTurno(
  sesion: string,
  result: GrokiTurnoOk,
): SkillEnvelope {
  if (!result.seguir) {
    return speechSkillResponse(result.decir, { endSession: true });
  }
  return keepGrokiConversacion(sesion, result.decir);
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
