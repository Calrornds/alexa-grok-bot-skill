import type { AppConfig } from "./config.js";
import {
  parseGrokiCommand,
  emocionFromSpanish,
  type GrokiAccion,
  type GrokiCommand,
  type GrokiEmocion,
} from "./groki-comandos.js";
import {
  fetchGrokiCanciones,
  postGrokiAccion,
  postGrokiActividad,
  postGrokiPausa,
  postGrokiPedido,
  type GrokiActividadRequest,
  type GrokiActividadResult,
  type GrokiPausa,
  type GrokiPedidoTipo,
} from "./robot-groki.js";
import {
  GROKI_CUENTO_RESPUESTA_MAX,
  postGrokiCuento,
  preguntaFromTexto,
  writtenCuentoPedido,
  writtenCuentoRepetir,
  type GrokiCuentoRequest,
  type GrokiCuentoResult,
} from "./groki-cuentos.js";
import {
  grokiJuegoAttributes,
  helpForGame,
  parseGrokiGameStart,
  playGrokiGameTurn,
  readGrokiJuegoState,
  resumePromptForGame,
  startGrokiGame,
  type GrokiJuegoState,
  type GrokiJuegoTurnResult,
} from "./groki-juegos.js";
import { resumeBridgeAudio } from "./robot-audio.js";
import {
  AUDIO_PLAYER_EVENTS,
  GROKI_BRIDGE_SPEECH,
  SPEECH,
  emptySkillResponse,
  grokiBridgeFailureSpeech,
  playSkillResponse,
  skillResponse,
  speakSsml,
  speechSkillResponse,
  stopSkillResponse,
  type SkillEnvelope,
} from "./speech.js";

export type GrokiAlexaSlot = {
  name?: string;
  value?: string;
};

export type GrokiAlexaEnvelope = {
  session?: {
    application?: { applicationId?: string };
    attributes?: Record<string, unknown>;
  };
  context?: {
    System?: {
      application?: { applicationId?: string };
      device?: { deviceId?: string };
    };
    AudioPlayer?: {
      token?: string;
      offsetInMilliseconds?: number;
    };
  };
  request?: {
    type?: string;
    intent?: {
      name?: string;
      slots?: Record<string, GrokiAlexaSlot | undefined>;
    };
  };
};

export const GROKI_SPEECH = {
  welcome: "Groki aquí. ¿Qué necesitas?",
  help: "Pide una canción o un cuento, un control de Groki, hora de dormir, buenos días, modo misión, o un juego: Simón dice, trivia o búsqueda del tesoro.",
  unrecognized:
    "No te entendí. Pide una canción, un control de Groki, hora de dormir, buenos días, modo misión, o un juego.",
  robotUnavailable: GROKI_BRIDGE_SPEECH.robotUnavailable,
  bridgeFailed: GROKI_BRIDGE_SPEECH.bridgeFailed,
  askFace: "¿Qué cara quieres que ponga Groki?",
  sleepInner:
    '<amazon:effect name="whispered">Hora de dormir. Groki ya se va a descansar.</amazon:effect>',
  missionInner:
    'Atención. Modo misión espía activado. <amazon:effect name="whispered">Groki entra en silencio.</amazon:effect>',
  despertar: "¡Buenos días! Groki ya despertó.",
  pedidoAccepted: "Listo, se lo paso a Groki.",
  pedidoBlocked: "Eso no se puede pedir por Alexa.",
  pedidoRateLimited: "Groki recibió muchos pedidos seguidos. Prueba en un momento.",
  pedidoTooLong: "Eso es muy largo para mandarlo a Groki.",
  repeatAviso: "Repite el aviso.",
  repeatPedido: "Repite el pedido.",
  repeatPerfil: "Repite el nombre.",
  repeatRespuesta: "Repite la respuesta.",
  askRespuesta: "Di respondo y luego tu respuesta.",
  askNombre: "Di soy y luego tu nombre.",
  needOpenActividad: "Primero hay que abrir la actividad.",
  cuentoFailed: "No pude leer el cuento.",
  paused: "En pausa.",
  pauseSaveFailed: "No pude guardar la pausa. Seguimos aquí.",
} as const;

const GROKI_PEDIDO_TEXTO_MAX = 240;
const GROKI_ACTIVIDAD_PERFIL_MAX = 30;
const GROKI_ACTIVIDAD_TEXTO_MAX = 240;

type GrokiActividadEspera = "respuesta" | "nombre";

type GrokiCuentoSesion = {
  sesion: string;
  pregunta: string;
};

function juegoEnvelope(result: GrokiJuegoTurnResult): SkillEnvelope {
  const envelope = speechSkillResponse(result.speech, {
    endSession: result.endSession,
    reprompt: result.reprompt,
  });
  const attributes = grokiJuegoAttributes(result.state);
  if (attributes) envelope.sessionAttributes = attributes;
  return envelope;
}

function slotValue(
  slots: Record<string, GrokiAlexaSlot | undefined> | undefined,
  name: string,
): string {
  const raw =
    slots?.[name]?.value ??
    slots?.query?.value ??
    slots?.cara?.value ??
    slots?.SearchQuery?.value ??
    "";
  return raw.trim();
}

function spokenFromRequest(envelope: GrokiAlexaEnvelope): string {
  const slots = envelope.request?.intent?.slots;
  const intentName = envelope.request?.intent?.name ?? "";
  if (intentName === "GrokiCaraIntent") {
    const cara = slots?.cara?.value?.trim() || slots?.query?.value?.trim() || "";
    if (cara) return cara.startsWith("dile") || cara.includes("cara")
      ? cara
      : `dile a Groki que ponga cara ${cara}`;
  }
  return slotValue(slots, "query");
}

function commandFromIntent(
  intentName: string,
  spoken: string,
): GrokiCommand {
  switch (intentName) {
    case "GrokiJukeboxIntent":
      return { kind: "jukebox", query: spoken };
    case "GrokiCuentoIntent":
      return { kind: "cuento", query: spoken };
    case "GrokiSaludarIntent":
      return { kind: "accion", accion: "saludar" };
    case "GrokiBailarIntent":
      return { kind: "accion", accion: "bailar" };
    case "GrokiSentarseIntent":
      return { kind: "accion", accion: "sentarse" };
    case "GrokiFotoIntent":
      return { kind: "accion", accion: "foto" };
    case "GrokiDormirIntent":
      return { kind: "accion", accion: "dormir" };
    case "GrokiDespertarIntent":
      return { kind: "accion", accion: "despertar" };
    case "GrokiMisionIntent":
      return { kind: "accion", accion: "mision" };
    case "GrokiCaraIntent": {
      const parsed = parseGrokiCommand(spoken);
      if (parsed.kind === "cara" || parsed.kind === "cara-desconocida") {
        return parsed;
      }
      const emocion = emocionFromSpanish(spoken);
      if (!emocion) return { kind: "cara-desconocida" };
      return { kind: "cara", emocion };
    }
    case "GrokiCaptureIntent":
    case "AMAZON.SearchQuery":
      return parseGrokiCommand(spoken);
    default:
      return parseGrokiCommand(spoken);
  }
}

function ackForAccion(accion: GrokiAccion): SkillEnvelope {
  switch (accion) {
    case "saludar":
      return speechSkillResponse("¡Listo, Groki te saluda!", { endSession: true });
    case "bailar":
      return speechSkillResponse("¡Listo, Groki ya está bailando!", { endSession: true });
    case "sentarse":
      return speechSkillResponse("¡Listo, Groki se sentó!", { endSession: true });
    case "foto":
      return speechSkillResponse("¡Listo, Groki sacó la foto!", { endSession: true });
    case "dormir":
      return skillResponse(
        speakSsml(GROKI_SPEECH.sleepInner, { endSession: true }),
      );
    case "despertar":
      return speechSkillResponse(GROKI_SPEECH.despertar, { endSession: true });
    case "mision":
      return skillResponse(
        speakSsml(GROKI_SPEECH.missionInner, { endSession: true }),
      );
    default: {
      const exhaustive: never = accion;
      return exhaustive;
    }
  }
}

async function playGrokiAudio(
  config: AppConfig,
  spokenQuery: string,
  bailar: boolean,
): Promise<SkillEnvelope> {
  const fetched = await fetchGrokiCanciones(
    config.robotBridge,
    spokenQuery,
    bailar,
    config.cosWebhookTimeoutMs,
  );
  if (!fetched.ok) {
    const text =
      fetched.reason === "rejected" ? SPEECH.audioRejected : SPEECH.audioFailed;
    return speechSkillResponse(text, { endSession: true });
  }
  return playSkillResponse(fetched.audio.url, fetched.audio.url, 0);
}

async function resumeGrokiPlayback(
  config: AppConfig,
  envelope: GrokiAlexaEnvelope,
): Promise<SkillEnvelope> {
  const token = envelope.context?.AudioPlayer?.token;
  const offset = envelope.context?.AudioPlayer?.offsetInMilliseconds ?? 0;
  const resumed = await resumeBridgeAudio(
    config.robotBridge,
    token,
    offset,
    Math.min(config.cosWebhookTimeoutMs, 7000),
  );
  if (resumed.ok) {
    return playSkillResponse(resumed.url, resumed.token, resumed.offset);
  }
  return speechSkillResponse(SPEECH.resumeFailed, { endSession: true });
}

async function runAccion(
  config: AppConfig,
  accion: GrokiAccion,
): Promise<SkillEnvelope> {
  const result = await postGrokiAccion(
    config.robotBridge,
    { accion },
    config.cosWebhookTimeoutMs,
  );
  if (result.ok) return ackForAccion(accion);
  return speechSkillResponse(grokiBridgeFailureSpeech(result.reason), { endSession: true });
}

function namedSlot(
  slots: Record<string, GrokiAlexaSlot | undefined> | undefined,
  name: string,
): string {
  return slots?.[name]?.value?.trim() ?? "";
}

function readGrokiActividadEspera(
  attributes: Record<string, unknown> | undefined,
): GrokiActividadEspera | undefined {
  const value = attributes?.grokiActividadEspera;
  if (value === "respuesta" || value === "nombre") return value;
  return undefined;
}

function actividadAsk(espera: GrokiActividadEspera): string {
  switch (espera) {
    case "respuesta":
      return GROKI_SPEECH.askRespuesta;
    case "nombre":
      return GROKI_SPEECH.askNombre;
    default: {
      const exhaustive: never = espera;
      return exhaustive;
    }
  }
}

function keepActividad(
  speech: string,
  espera: GrokiActividadEspera,
): SkillEnvelope {
  const prompt = actividadAsk(espera);
  const envelope = speechSkillResponse(speech, { endSession: false, reprompt: prompt });
  envelope.sessionAttributes = { grokiActividadEspera: espera };
  return envelope;
}

function speakActividad(result: GrokiActividadResult): SkillEnvelope {
  if (result.ok) {
    switch (result.estado) {
      case "abierta":
        if (result.espera_respuesta) {
          return keepActividad(
            `${result.decir} ${GROKI_SPEECH.askRespuesta}`,
            "respuesta",
          );
        }
        return speechSkillResponse(result.decir, { endSession: true });
      case "perfil_desconocido":
        return keepActividad(
          `${result.decir} ${GROKI_SPEECH.askNombre}`,
          "nombre",
        );
      case "sin_actividad":
      case "terminada":
      case "bloqueada":
        return speechSkillResponse(result.decir, { endSession: true });
      default: {
        const exhaustive: never = result;
        return exhaustive;
      }
    }
  }
  switch (result.reason) {
    case "unavailable":
      return speechSkillResponse(GROKI_SPEECH.robotUnavailable, { endSession: true });
    case "rate_limited":
      return speechSkillResponse(GROKI_SPEECH.pedidoRateLimited, { endSession: true });
    case "unconfigured":
    case "failed":
      return speechSkillResponse(GROKI_SPEECH.bridgeFailed, { endSession: true });
    default: {
      const exhaustive: never = result.reason;
      return exhaustive;
    }
  }
}

async function runActividad(
  config: AppConfig,
  request: GrokiActividadRequest,
): Promise<SkillEnvelope> {
  const result = await postGrokiActividad(
    config.robotBridge,
    request,
    config.cosWebhookTimeoutMs,
  );
  return speakActividad(result);
}

function repeatActividadField(
  espera: GrokiActividadEspera | undefined,
  repeat: string,
): SkillEnvelope {
  if (espera) return keepActividad(repeat, espera);
  return speechSkillResponse(repeat, { endSession: false, reprompt: repeat });
}

async function runPedidoLibre(
  config: AppConfig,
  tipo: GrokiPedidoTipo,
  texto: string,
): Promise<SkillEnvelope> {
  if (!texto) {
    let repeat: string;
    switch (tipo) {
      case "aviso":
        repeat = GROKI_SPEECH.repeatAviso;
        break;
      case "pedido":
        repeat = GROKI_SPEECH.repeatPedido;
        break;
      default: {
        const exhaustive: never = tipo;
        return exhaustive;
      }
    }
    return speechSkillResponse(repeat, { endSession: false, reprompt: repeat });
  }
  if (texto.length > GROKI_PEDIDO_TEXTO_MAX) {
    return speechSkillResponse(GROKI_SPEECH.pedidoTooLong, { endSession: true });
  }
  const result = await postGrokiPedido(
    config.robotBridge,
    { tipo, texto },
    config.cosWebhookTimeoutMs,
  );
  if (result.ok) {
    switch (result.estado) {
      case "aceptado":
        return speechSkillResponse(GROKI_SPEECH.pedidoAccepted, { endSession: true });
      case "bloqueado":
        return speechSkillResponse(GROKI_SPEECH.pedidoBlocked, { endSession: true });
      default: {
        const exhaustive: never = result.estado;
        return exhaustive;
      }
    }
  }
  switch (result.reason) {
    case "unavailable":
      return speechSkillResponse(GROKI_SPEECH.robotUnavailable, { endSession: true });
    case "rate_limited":
      return speechSkillResponse(GROKI_SPEECH.pedidoRateLimited, { endSession: true });
    case "unconfigured":
    case "failed":
      return speechSkillResponse(GROKI_SPEECH.bridgeFailed, { endSession: true });
    default: {
      const exhaustive: never = result.reason;
      return exhaustive;
    }
  }
}

async function runCara(
  config: AppConfig,
  emocion: GrokiEmocion,
): Promise<SkillEnvelope> {
  const result = await postGrokiAccion(
    config.robotBridge,
    { accion: "cara", emocion },
    config.cosWebhookTimeoutMs,
  );
  if (result.ok) {
    return speechSkillResponse("¡Listo, Groki puso esa cara!", { endSession: true });
  }
  return speechSkillResponse(grokiBridgeFailureSpeech(result.reason), { endSession: true });
}

async function dispatchCommand(
  config: AppConfig,
  command: GrokiCommand,
): Promise<SkillEnvelope> {
  switch (command.kind) {
    case "jukebox":
      return playGrokiAudio(config, command.query, true);
    case "cuento":
      return startCuento(config, command.query);
    case "accion":
      return runAccion(config, command.accion);
    case "cara":
      return runCara(config, command.emocion);
    case "cara-desconocida":
      return speechSkillResponse(GROKI_SPEECH.askFace, {
        endSession: false,
        reprompt: GROKI_SPEECH.askFace,
      });
    case "unrecognized":
      return speechSkillResponse(GROKI_SPEECH.unrecognized, {
        endSession: false,
        reprompt: GROKI_SPEECH.help,
      });
    default: {
      const exhaustive: never = command;
      return exhaustive;
    }
  }
}

function readGrokiCuentoSesion(
  attributes: Record<string, unknown> | undefined,
): GrokiCuentoSesion | undefined {
  const sesion = attributes?.grokiCuentoSesion;
  if (typeof sesion !== "string" || sesion.length < 1) return undefined;
  const pregunta =
    typeof attributes?.grokiCuentoPregunta === "string" &&
    attributes.grokiCuentoPregunta
      ? attributes.grokiCuentoPregunta
      : GROKI_SPEECH.help;
  return { sesion, pregunta };
}

function speakCuento(result: GrokiCuentoResult): SkillEnvelope {
  if (!result.ok) {
    return speechSkillResponse(GROKI_SPEECH.cuentoFailed, { endSession: true });
  }
  if (result.fin || !result.escuchar) {
    return speechSkillResponse(result.texto, { endSession: true });
  }
  const pregunta = preguntaFromTexto(result.texto);
  const envelope = speechSkillResponse(result.texto, {
    endSession: false,
    reprompt: pregunta,
  });
  envelope.sessionAttributes = {
    grokiCuentoSesion: result.sesion,
    grokiCuentoPregunta: pregunta,
  };
  return envelope;
}

async function runCuento(
  config: AppConfig,
  request: GrokiCuentoRequest,
): Promise<SkillEnvelope> {
  const result = await postGrokiCuento(
    config.robotBridge,
    request,
    config.cosWebhookTimeoutMs,
  );
  return speakCuento(result);
}

async function startCuento(
  config: AppConfig,
  spoken: string,
): Promise<SkillEnvelope> {
  const pedido = writtenCuentoPedido(spoken);
  if (!pedido) return playGrokiAudio(config, spoken, false);
  return runCuento(config, {
    accion: "iniciar",
    pedido,
    repetir: writtenCuentoRepetir(spoken),
  });
}

function keepCuento(
  sesion: GrokiCuentoSesion,
  speech: string,
): SkillEnvelope {
  const envelope = speechSkillResponse(speech, {
    endSession: false,
    reprompt: sesion.pregunta,
  });
  envelope.sessionAttributes = {
    grokiCuentoSesion: sesion.sesion,
    grokiCuentoPregunta: sesion.pregunta,
  };
  return envelope;
}

async function continueCuento(
  config: AppConfig,
  sesion: GrokiCuentoSesion,
  spoken: string,
): Promise<SkillEnvelope> {
  if (!spoken) {
    return runCuento(config, {
      accion: "seguir",
      sesion: sesion.sesion,
      respuesta: "",
      silencio: true,
    });
  }
  return runCuento(config, {
    accion: "seguir",
    sesion: sesion.sesion,
    respuesta: spoken.slice(0, GROKI_CUENTO_RESPUESTA_MAX),
    silencio: false,
  });
}

async function pauseCuento(
  config: AppConfig,
  sesion: GrokiCuentoSesion,
): Promise<SkillEnvelope> {
  return runCuento(config, { accion: "pausar", sesion: sesion.sesion });
}

function readDeviceId(envelope: GrokiAlexaEnvelope): string | undefined {
  const deviceId = envelope.context?.System?.device?.deviceId;
  if (typeof deviceId !== "string") return undefined;
  if (deviceId.length < 1 || deviceId.length > 256) return undefined;
  return deviceId;
}

function isLifecycleIntent(intentName: string): boolean {
  return (
    intentName === "AMAZON.PauseIntent" ||
    intentName === "AMAZON.StopIntent" ||
    intentName === "AMAZON.CancelIntent" ||
    intentName === "AMAZON.ResumeIntent"
  );
}

function keepGame(
  state: GrokiJuegoState,
  speech: string,
  reprompt: string,
): SkillEnvelope {
  const envelope = speechSkillResponse(speech, { endSession: false, reprompt });
  envelope.sessionAttributes = grokiJuegoAttributes(state);
  return envelope;
}

function pauseFailed(state: GrokiJuegoState | undefined, espera: GrokiActividadEspera | undefined): SkillEnvelope {
  if (state) {
    return keepGame(state, GROKI_SPEECH.pauseSaveFailed, GROKI_SPEECH.pauseSaveFailed);
  }
  if (espera) {
    return keepActividad(GROKI_SPEECH.pauseSaveFailed, espera);
  }
  return speechSkillResponse(GROKI_SPEECH.pauseSaveFailed, {
    endSession: false,
    reprompt: GROKI_SPEECH.help,
  });
}

async function forgetPausa(
  config: AppConfig,
  envelope: GrokiAlexaEnvelope,
): Promise<void> {
  const aparato = readDeviceId(envelope);
  if (!aparato) return;
  await postGrokiPausa(
    config.robotBridge,
    { accion: "borrar", aparato },
    config.cosWebhookTimeoutMs,
  );
}

async function savePausa(
  config: AppConfig,
  envelope: GrokiAlexaEnvelope,
  pausa: GrokiPausa,
): Promise<boolean> {
  const aparato = readDeviceId(envelope);
  if (!aparato) return false;
  const saved = await postGrokiPausa(
    config.robotBridge,
    { accion: "guardar", aparato, pausa },
    config.cosWebhookTimeoutMs,
  );
  return saved.ok;
}

async function readPausa(
  config: AppConfig,
  envelope: GrokiAlexaEnvelope,
): Promise<GrokiPausa | null | undefined> {
  const aparato = readDeviceId(envelope);
  if (!aparato) return undefined;
  const leido = await postGrokiPausa(
    config.robotBridge,
    { accion: "leer", aparato },
    config.cosWebhookTimeoutMs,
  );
  if (!leido.ok) return undefined;
  return leido.pausa;
}

function resumeGameEnvelope(state: GrokiJuegoState): SkillEnvelope {
  const prompt = resumePromptForGame(state);
  return keepGame(state, prompt.speech, prompt.reprompt);
}

async function finishSavedActividad(
  config: AppConfig,
  envelope: GrokiAlexaEnvelope,
): Promise<SkillEnvelope> {
  const result = await postGrokiActividad(
    config.robotBridge,
    { accion: "salir" },
    config.cosWebhookTimeoutMs,
  );
  await forgetPausa(config, envelope);
  if (!result.ok) {
    switch (result.reason) {
      case "unavailable":
        return speechSkillResponse(GROKI_SPEECH.robotUnavailable, {
          endSession: true,
        });
      case "rate_limited":
        return speechSkillResponse(GROKI_SPEECH.pedidoRateLimited, {
          endSession: true,
        });
      case "unconfigured":
      case "failed":
        return speechSkillResponse(GROKI_SPEECH.bridgeFailed, {
          endSession: true,
        });
      default: {
        const exhaustive: never = result.reason;
        return exhaustive;
      }
    }
  }
  return speakActividad(result);
}

async function nothingOpenLifecycle(
  config: AppConfig,
  envelope: GrokiAlexaEnvelope,
  intentName: string,
): Promise<SkillEnvelope> {
  if (
    intentName === "AMAZON.PauseIntent" ||
    intentName === "AMAZON.StopIntent" ||
    intentName === "AMAZON.CancelIntent"
  ) {
    return stopSkillResponse();
  }
  return resumeGrokiPlayback(config, envelope);
}

async function handleGrokiLifecycle(
  config: AppConfig,
  envelope: GrokiAlexaEnvelope,
  intentName: string,
): Promise<SkillEnvelope> {
  const cuentoSesion = readGrokiCuentoSesion(envelope.session?.attributes);
  if (cuentoSesion) {
    if (intentName === "AMAZON.ResumeIntent") {
      return continueCuento(config, cuentoSesion, spokenFromRequest(envelope));
    }
    return pauseCuento(config, cuentoSesion);
  }

  const gameState = readGrokiJuegoState(envelope.session?.attributes);
  if (gameState) {
    if (intentName === "AMAZON.PauseIntent") {
      const saved = await savePausa(config, envelope, {
        tipo: "juego",
        juego: gameState.juego,
        turno: gameState.turno,
        puntaje: gameState.puntaje,
        pista: gameState.pista,
      });
      if (!saved) return pauseFailed(gameState, undefined);
      return speechSkillResponse(GROKI_SPEECH.paused, { endSession: true });
    }
    if (intentName === "AMAZON.ResumeIntent") {
      return resumeGameEnvelope(gameState);
    }
    return juegoEnvelope(await playGrokiGameTurn(config, gameState, "para"));
  }

  const actividadEspera = readGrokiActividadEspera(envelope.session?.attributes);
  if (actividadEspera) {
    if (intentName === "AMAZON.PauseIntent") {
      const saved = await savePausa(config, envelope, {
        tipo: "actividad",
        espera: actividadEspera,
      });
      if (!saved) return pauseFailed(undefined, actividadEspera);
      return speechSkillResponse(GROKI_SPEECH.paused, { endSession: true });
    }
    if (intentName === "AMAZON.ResumeIntent") {
      return keepActividad(actividadAsk(actividadEspera), actividadEspera);
    }
    return finishSavedActividad(config, envelope);
  }

  const saved = await readPausa(config, envelope);
  if (!saved) {
    return nothingOpenLifecycle(config, envelope, intentName);
  }

  if (intentName === "AMAZON.PauseIntent") {
    return speechSkillResponse(GROKI_SPEECH.paused, { endSession: true });
  }

  if (intentName === "AMAZON.ResumeIntent") {
    if (saved.tipo === "juego") {
      await forgetPausa(config, envelope);
      return resumeGameEnvelope(saved);
    }
    const estado = await postGrokiActividad(
      config.robotBridge,
      { accion: "estado" },
      config.cosWebhookTimeoutMs,
    );
    if (!estado.ok) {
      switch (estado.reason) {
        case "unavailable":
          return speechSkillResponse(GROKI_SPEECH.robotUnavailable, {
            endSession: true,
          });
        case "rate_limited":
          return speechSkillResponse(GROKI_SPEECH.pedidoRateLimited, {
            endSession: true,
          });
        case "unconfigured":
        case "failed":
          return speechSkillResponse(GROKI_SPEECH.bridgeFailed, {
            endSession: true,
          });
        default: {
          const exhaustive: never = estado.reason;
          return exhaustive;
        }
      }
    }
    if (estado.estado !== "abierta") {
      await forgetPausa(config, envelope);
      return resumeGrokiPlayback(config, envelope);
    }
    await forgetPausa(config, envelope);
    return keepActividad(
      `${estado.decir} ${actividadAsk(saved.espera)}`,
      saved.espera,
    );
  }

  if (saved.tipo === "juego") {
    await forgetPausa(config, envelope);
    return juegoEnvelope(
      await playGrokiGameTurn(config, saved, "para"),
    );
  }
  return finishSavedActividad(config, envelope);
}

function keepActividadSession(
  result: SkillEnvelope,
  envelope: GrokiAlexaEnvelope,
): SkillEnvelope {
  const espera = readGrokiActividadEspera(envelope.session?.attributes);
  if (!espera) return result;
  if (result.response.shouldEndSession) return result;
  if (result.sessionAttributes?.juego) return result;
  if (result.sessionAttributes?.grokiCuentoSesion) return result;
  if (result.sessionAttributes?.grokiActividadEspera) return result;
  result.sessionAttributes = {
    ...result.sessionAttributes,
    grokiActividadEspera: espera,
  };
  return result;
}

export async function handleGrokiAlexaEnvelope(
  config: AppConfig,
  envelope: GrokiAlexaEnvelope,
): Promise<SkillEnvelope> {
  return keepActividadSession(
    await dispatchGrokiAlexaEnvelope(config, envelope),
    envelope,
  );
}

async function dispatchGrokiAlexaEnvelope(
  config: AppConfig,
  envelope: GrokiAlexaEnvelope,
): Promise<SkillEnvelope> {
  const request = envelope.request;
  const type = request?.type ?? "";
  const intentName = request?.intent?.name ?? "";

  if (AUDIO_PLAYER_EVENTS.has(type)) {
    return emptySkillResponse();
  }

  if (type === "LaunchRequest") {
    return speechSkillResponse(GROKI_SPEECH.welcome, {
      endSession: false,
      reprompt: GROKI_SPEECH.help,
    });
  }

  const cuentoSesion = readGrokiCuentoSesion(envelope.session?.attributes);

  if (type === "SessionEndedRequest") {
    if (cuentoSesion) {
      await postGrokiCuento(
        config.robotBridge,
        { accion: "pausar", sesion: cuentoSesion.sesion },
        config.cosWebhookTimeoutMs,
      );
    }
    return { version: "1.0", response: { shouldEndSession: true } };
  }

  const gameState = readGrokiJuegoState(envelope.session?.attributes);

  if (type === "IntentRequest") {
    if (isLifecycleIntent(intentName)) {
      return handleGrokiLifecycle(config, envelope, intentName);
    }

    if (cuentoSesion) {
      if (intentName === "AMAZON.NavigateHomeIntent") {
        return pauseCuento(config, cuentoSesion);
      }
      if (intentName === "AMAZON.HelpIntent") {
        return keepCuento(cuentoSesion, cuentoSesion.pregunta);
      }
      return continueCuento(config, cuentoSesion, spokenFromRequest(envelope));
    }

    const actividadEspera = readGrokiActividadEspera(envelope.session?.attributes);

    if (intentName === "AMAZON.HelpIntent") {
      if (gameState) {
        const help = helpForGame(gameState.juego);
        const kept = speechSkillResponse(help, { endSession: false, reprompt: help });
        kept.sessionAttributes = grokiJuegoAttributes(gameState);
        return kept;
      }
      if (actividadEspera) {
        return keepActividad(actividadAsk(actividadEspera), actividadEspera);
      }
      return speechSkillResponse(GROKI_SPEECH.help, {
        endSession: false,
        reprompt: GROKI_SPEECH.help,
      });
    }

    if (intentName === "AMAZON.FallbackIntent" && actividadEspera) {
      return keepActividad(actividadAsk(actividadEspera), actividadEspera);
    }

    if (
      intentName === "AMAZON.FallbackIntent" ||
      intentName === "AMAZON.NavigateHomeIntent"
    ) {
      return speechSkillResponse(
        intentName === "AMAZON.NavigateHomeIntent"
          ? GROKI_SPEECH.welcome
          : GROKI_SPEECH.unrecognized,
        {
          endSession: false,
          reprompt: GROKI_SPEECH.help,
        },
      );
    }

    if (intentName === "GrokiAvisoIntent") {
      return runPedidoLibre(
        config,
        "aviso",
        namedSlot(request?.intent?.slots, "aviso"),
      );
    }
    if (intentName === "GrokiPedidoIntent") {
      return runPedidoLibre(
        config,
        "pedido",
        namedSlot(request?.intent?.slots, "pedido"),
      );
    }

    if (gameState && intentName === "GrokiActividadResponderIntent") {
      const spoken = namedSlot(request?.intent?.slots, "respuesta");
      if (!spoken) {
        const help = helpForGame(gameState.juego);
        const kept = speechSkillResponse(help, { endSession: false, reprompt: help });
        kept.sessionAttributes = grokiJuegoAttributes(gameState);
        return kept;
      }
      return juegoEnvelope(await playGrokiGameTurn(config, gameState, spoken));
    }

    if (
      gameState &&
      (intentName === "GrokiActividadIntent" ||
        intentName === "GrokiActividadEstadoIntent" ||
        intentName === "GrokiActividadSalirIntent" ||
        intentName === "GrokiActividadUnirseIntent")
    ) {
      const spoken =
        intentName === "GrokiActividadUnirseIntent"
          ? namedSlot(request?.intent?.slots, "perfil")
          : "";
      if (spoken) {
        return juegoEnvelope(await playGrokiGameTurn(config, gameState, spoken));
      }
      const help = helpForGame(gameState.juego);
      const kept = speechSkillResponse(help, { endSession: false, reprompt: help });
      kept.sessionAttributes = grokiJuegoAttributes(gameState);
      return kept;
    }

    if (intentName === "GrokiActividadIntent") {
      const opened = await postGrokiActividad(
        config.robotBridge,
        { accion: "abrir" },
        config.cosWebhookTimeoutMs,
      );
      if (opened.ok) await forgetPausa(config, envelope);
      return speakActividad(opened);
    }
    if (intentName === "GrokiActividadEstadoIntent") {
      return runActividad(config, { accion: "estado" });
    }
    if (intentName === "GrokiActividadSalirIntent") {
      return runActividad(config, { accion: "salir" });
    }
    if (intentName === "GrokiActividadUnirseIntent") {
      const perfil = namedSlot(request?.intent?.slots, "perfil");
      if (!perfil || perfil.length > GROKI_ACTIVIDAD_PERFIL_MAX) {
        return repeatActividadField(actividadEspera, GROKI_SPEECH.repeatPerfil);
      }
      return runActividad(config, { accion: "unirse", perfil });
    }
    if (intentName === "GrokiActividadResponderIntent") {
      if (actividadEspera !== "respuesta") {
        if (actividadEspera === "nombre") {
          return keepActividad(GROKI_SPEECH.askNombre, "nombre");
        }
        return speechSkillResponse(GROKI_SPEECH.needOpenActividad, {
          endSession: false,
          reprompt: GROKI_SPEECH.needOpenActividad,
        });
      }
      const texto = namedSlot(request?.intent?.slots, "respuesta");
      if (!texto || texto.length > GROKI_ACTIVIDAD_TEXTO_MAX) {
        return repeatActividadField(actividadEspera, GROKI_SPEECH.repeatRespuesta);
      }
      return runActividad(config, { accion: "responder", texto });
    }

    if (actividadEspera && intentName === "GrokiCaptureIntent") {
      const texto = namedSlot(request?.intent?.slots, "SearchQuery");
      switch (actividadEspera) {
        case "respuesta":
          if (!texto || texto.length > GROKI_ACTIVIDAD_TEXTO_MAX) {
            return repeatActividadField(
              actividadEspera,
              GROKI_SPEECH.repeatRespuesta,
            );
          }
          return runActividad(config, { accion: "responder", texto });
        case "nombre":
          if (!texto || texto.length > GROKI_ACTIVIDAD_PERFIL_MAX) {
            return repeatActividadField(actividadEspera, GROKI_SPEECH.repeatPerfil);
          }
          return runActividad(config, { accion: "unirse", perfil: texto });
        default: {
          const exhaustive: never = actividadEspera;
          return exhaustive;
        }
      }
    }

    const spoken = spokenFromRequest(envelope);
    if (!spoken && intentName === "GrokiCaptureIntent") {
      return speechSkillResponse(GROKI_SPEECH.help, {
        endSession: false,
        reprompt: GROKI_SPEECH.help,
      });
    }
    const started =
      intentName === "GrokiSimonIntent"
        ? "simon"
        : intentName === "GrokiTriviaIntent"
          ? "trivia"
          : intentName === "GrokiTesoroIntent"
            ? "tesoro"
            : parseGrokiGameStart(spoken);
    if (started) {
      const startedGame = juegoEnvelope(await startGrokiGame(config, started));
      if (startedGame.sessionAttributes?.juego) {
        await forgetPausa(config, envelope);
      }
      return startedGame;
    }
    if (gameState) {
      return juegoEnvelope(await playGrokiGameTurn(config, gameState, spoken));
    }
    const commanded = await dispatchCommand(
      config,
      commandFromIntent(intentName, spoken),
    );
    if (commanded.sessionAttributes?.grokiCuentoSesion) {
      await forgetPausa(config, envelope);
    }
    return commanded;
  }

  return speechSkillResponse(GROKI_SPEECH.unrecognized, {
    endSession: false,
    reprompt: GROKI_SPEECH.help,
  });
}

