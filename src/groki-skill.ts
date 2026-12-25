import type { AppConfig } from "./config.js";
import {
  parseGrokiCommand,
  emocionFromSpanish,
  type GrokiAccion,
  type GrokiCommand,
  type GrokiEmocion,
} from "./groki-comandos.js";
import { fetchGrokiCanciones, postGrokiAccion } from "./robot-groki.js";
import {
  grokiJuegoAttributes,
  helpForGame,
  parseGrokiGameStart,
  playGrokiGameTurn,
  readGrokiJuegoState,
  startGrokiGame,
  type GrokiJuegoTurnResult,
} from "./groki-juegos.js";
import {
  fetchBridgeAudio,
  isAllowedBridgeAudioUrl,
} from "./robot-audio.js";
import {
  SPEECH,
  emptySkillResponse,
  playDirective,
  skillResponse,
  speak,
  speakSsml,
  stopDirective,
  type Response as AlexaResponse,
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

type SkillEnvelope = {
  version: string;
  sessionAttributes?: Record<string, unknown>;
  response: AlexaResponse;
};

const AUDIO_PLAYER_EVENTS = new Set([
  "AudioPlayer.PlaybackStarted",
  "AudioPlayer.PlaybackFinished",
  "AudioPlayer.PlaybackStopped",
  "AudioPlayer.PlaybackNearlyFinished",
  "AudioPlayer.PlaybackFailed",
]);

export const GROKI_SPEECH = {
  welcome: "Groki aquí. ¿Qué necesitas?",
  help: "Pide una canción o un cuento, un control de Groki, hora de dormir, buenos días, modo misión, o un juego: Simón dice, trivia o búsqueda del tesoro.",
  unrecognized:
    "No te entendí. Pide una canción, un control de Groki, hora de dormir, buenos días, modo misión, o un juego.",
  robotUnavailable: "Groki no está conectado.",
  bridgeFailed: "No pude hablar con Groki.",
  askFace: "¿Qué cara quieres que ponga Groki?",
  sleepInner:
    '<amazon:effect name="whispered">Hora de dormir. Groki ya se va a descansar.</amazon:effect>',
  missionInner:
    'Atención. Modo misión espía activado. <amazon:effect name="whispered">Groki entra en silencio.</amazon:effect>',
  despertar: "¡Buenos días! Groki ya despertó.",
} as const;

function grokiSpeech(
  text: string,
  options: { endSession?: boolean; reprompt?: string } = {},
): SkillEnvelope {
  return skillResponse(speak(text, options));
}

function juegoEnvelope(result: GrokiJuegoTurnResult): SkillEnvelope {
  const envelope = grokiSpeech(result.speech, {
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
      return grokiSpeech("¡Listo, Groki te saluda!", { endSession: true });
    case "bailar":
      return grokiSpeech("¡Listo, Groki ya está bailando!", { endSession: true });
    case "sentarse":
      return grokiSpeech("¡Listo, Groki se sentó!", { endSession: true });
    case "foto":
      return grokiSpeech("¡Listo, Groki sacó la foto!", { endSession: true });
    case "dormir":
      return skillResponse(
        speakSsml(GROKI_SPEECH.sleepInner, { endSession: true }),
      );
    case "despertar":
      return grokiSpeech(GROKI_SPEECH.despertar, { endSession: true });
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

function playResponse(url: string, token: string, offset: number): SkillEnvelope {
  return skillResponse({
    shouldEndSession: true,
    directives: [playDirective(url, token, offset)],
  });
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
    return grokiSpeech(text, { endSession: true });
  }
  return playResponse(fetched.audio.url, fetched.audio.url, 0);
}

async function resumeGrokiPlayback(
  config: AppConfig,
  envelope: GrokiAlexaEnvelope,
): Promise<SkillEnvelope> {
  const token = envelope.context?.AudioPlayer?.token;
  const offset = envelope.context?.AudioPlayer?.offsetInMilliseconds ?? 0;
  const bridgeUrl = config.robotBridge?.url;
  if (token && bridgeUrl && isAllowedBridgeAudioUrl(token, bridgeUrl)) {
    return playResponse(token, token, offset);
  }
  const fetched = await fetchBridgeAudio(
    config.robotBridge,
    "",
    Math.min(config.cosWebhookTimeoutMs, 7000),
  );
  if (fetched.ok) {
    return playResponse(fetched.audio.url, fetched.audio.url, offset);
  }
  return grokiSpeech(SPEECH.resumeFailed, { endSession: true });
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
  if (result.reason === "unavailable") {
    return grokiSpeech(GROKI_SPEECH.robotUnavailable, { endSession: true });
  }
  return grokiSpeech(GROKI_SPEECH.bridgeFailed, { endSession: true });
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
    return grokiSpeech("¡Listo, Groki puso esa cara!", { endSession: true });
  }
  if (result.reason === "unavailable") {
    return grokiSpeech(GROKI_SPEECH.robotUnavailable, { endSession: true });
  }
  return grokiSpeech(GROKI_SPEECH.bridgeFailed, { endSession: true });
}

async function dispatchCommand(
  config: AppConfig,
  command: GrokiCommand,
): Promise<SkillEnvelope> {
  switch (command.kind) {
    case "jukebox":
      return playGrokiAudio(config, command.query, true);
    case "cuento":
      return playGrokiAudio(config, command.query, false);
    case "accion":
      return runAccion(config, command.accion);
    case "cara":
      return runCara(config, command.emocion);
    case "cara-desconocida":
      return grokiSpeech(GROKI_SPEECH.askFace, {
        endSession: false,
        reprompt: GROKI_SPEECH.askFace,
      });
    case "unrecognized":
      return grokiSpeech(GROKI_SPEECH.unrecognized, {
        endSession: false,
        reprompt: GROKI_SPEECH.help,
      });
    default: {
      const exhaustive: never = command;
      return exhaustive;
    }
  }
}

export async function handleGrokiAlexaEnvelope(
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
    return grokiSpeech(GROKI_SPEECH.welcome, {
      endSession: false,
      reprompt: GROKI_SPEECH.help,
    });
  }

  if (type === "SessionEndedRequest") {
    return { version: "1.0", response: { shouldEndSession: true } };
  }

  const gameState = readGrokiJuegoState(envelope.session?.attributes);

  if (type === "IntentRequest") {
    if (intentName === "AMAZON.StopIntent" && gameState) {
      return juegoEnvelope(await playGrokiGameTurn(config, gameState, "para"));
    }

    if (
      intentName === "AMAZON.PauseIntent" ||
      intentName === "AMAZON.StopIntent" ||
      intentName === "AMAZON.CancelIntent"
    ) {
      return skillResponse({
        shouldEndSession: true,
        directives: [stopDirective()],
      });
    }

    if (intentName === "AMAZON.ResumeIntent") {
      return resumeGrokiPlayback(config, envelope);
    }

    if (intentName === "AMAZON.HelpIntent") {
      if (gameState) {
        const help = helpForGame(gameState.juego);
        const kept = grokiSpeech(help, { endSession: false, reprompt: help });
        kept.sessionAttributes = grokiJuegoAttributes(gameState);
        return kept;
      }
      return grokiSpeech(GROKI_SPEECH.help, {
        endSession: false,
        reprompt: GROKI_SPEECH.help,
      });
    }

    if (
      intentName === "AMAZON.FallbackIntent" ||
      intentName === "AMAZON.NavigateHomeIntent"
    ) {
      return grokiSpeech(
        intentName === "AMAZON.NavigateHomeIntent"
          ? GROKI_SPEECH.welcome
          : GROKI_SPEECH.unrecognized,
        {
          endSession: false,
          reprompt: GROKI_SPEECH.help,
        },
      );
    }

    const spoken = spokenFromRequest(envelope);
    if (!spoken && intentName === "GrokiCaptureIntent") {
      return grokiSpeech(GROKI_SPEECH.help, {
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
      return juegoEnvelope(await startGrokiGame(config, started));
    }
    if (gameState) {
      return juegoEnvelope(await playGrokiGameTurn(config, gameState, spoken));
    }
    return dispatchCommand(config, commandFromIntent(intentName, spoken));
  }

  return grokiSpeech(GROKI_SPEECH.unrecognized, {
    endSession: false,
    reprompt: GROKI_SPEECH.help,
  });
}

export function grokiSkillIdMisconfigured(config: AppConfig): boolean {
  return config.nodeEnv === "production" && !config.alexaGrokiSkillId;
}

export function grokiApplicationIdAllowed(
  config: AppConfig,
  applicationId: string | undefined,
): boolean {
  if (!config.alexaGrokiSkillId) {
    return config.nodeEnv !== "production";
  }
  return applicationId === config.alexaGrokiSkillId;
}

