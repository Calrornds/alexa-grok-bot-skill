export type PlainSpeech = { type: "PlainText"; text: string };

export type SsmlSpeech = { type: "SSML"; ssml: string };

export type OutputSpeech = PlainSpeech | SsmlSpeech;

export type AudioPlayerPlayDirective = {
  type: "AudioPlayer.Play";
  playBehavior: "REPLACE_ALL";
  audioItem: {
    stream: {
      url: string;
      token: string;
      offsetInMilliseconds: number;
    };
  };
};

export type AudioPlayerStopDirective = {
  type: "AudioPlayer.Stop";
};

export type AlexaDirective = AudioPlayerPlayDirective | AudioPlayerStopDirective;

export type Response = {
  outputSpeech?: OutputSpeech;
  reprompt?: { outputSpeech: PlainSpeech };
  shouldEndSession?: boolean;
  directives?: AlexaDirective[];
};

export const SPEECH = {
  welcome: "Chief aquí. ¿Qué necesitas?",
  help: "Di un pedido para Chief. Para Linxis, empieza con que Linxis. Para música o un cuento del robot, pide que lo ponga.",
  goodbye: "Hasta luego.",
  fallback: "No te entendí. Pide algo a Chief, o pide música del robot.",
  ackEmptyQuery: "¿Qué le pido a Chief?",
  ackWakeFailed: "No pude enlazar con el bot. Prueba otra vez desde la app.",
  audioFailed: "No pude obtener el audio del puente.",
  audioRejected: "Esa URL de audio no es válida.",
  resumeFailed: "No hay audio para reanudar.",
} as const;

export function ackForBot(displayName: string): string {
  return `Listo, ${displayName} ya está en eso.`;
}

export function escapeSsml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export function speakSsml(
  ssmlInner: string,
  options: { endSession?: boolean; reprompt?: string } = {},
): Response {
  const endSession = options.endSession ?? true;
  const response: Response = {
    outputSpeech: {
      type: "SSML",
      ssml: `<speak>${ssmlInner}</speak>`,
    },
    shouldEndSession: endSession,
  };

  if (!endSession && options.reprompt) {
    response.reprompt = {
      outputSpeech: {
        type: "PlainText",
        text: options.reprompt,
      },
    };
  }

  return response;
}

export function speak(
  text: string,
  options: { endSession?: boolean; reprompt?: string } = {},
): Response {
  const endSession = options.endSession ?? true;
  const response: Response = {
    outputSpeech: {
      type: "PlainText",
      text,
    },
    shouldEndSession: endSession,
  };

  if (!endSession && options.reprompt) {
    response.reprompt = {
      outputSpeech: {
        type: "PlainText",
        text: options.reprompt,
      },
    };
  }

  return response;
}

export function playDirective(
  url: string,
  token: string,
  offsetInMilliseconds: number,
): AudioPlayerPlayDirective {
  return {
    type: "AudioPlayer.Play",
    playBehavior: "REPLACE_ALL",
    audioItem: {
      stream: {
        url,
        token,
        offsetInMilliseconds,
      },
    },
  };
}

export function stopDirective(): AudioPlayerStopDirective {
  return { type: "AudioPlayer.Stop" };
}

export const AUDIO_PLAYER_EVENTS = new Set([
  "AudioPlayer.PlaybackStarted",
  "AudioPlayer.PlaybackFinished",
  "AudioPlayer.PlaybackStopped",
  "AudioPlayer.PlaybackNearlyFinished",
  "AudioPlayer.PlaybackFailed",
]);

export const GROKI_BRIDGE_SPEECH = {
  robotUnavailable: "Groki no está conectado.",
  bridgeFailed: "No pude hablar con Groki.",
} as const;

export function grokiBridgeFailureSpeech(
  reason: "unconfigured" | "unavailable" | "failed",
): string {
  return reason === "unavailable"
    ? GROKI_BRIDGE_SPEECH.robotUnavailable
    : GROKI_BRIDGE_SPEECH.bridgeFailed;
}

export type SkillEnvelope = {
  version: string;
  sessionAttributes?: Record<string, unknown>;
  response: Response;
};

export function skillResponse(response: Response): SkillEnvelope {
  return {
    version: "1.0",
    response,
  };
}

export function speechSkillResponse(
  text: string,
  options: { endSession?: boolean; reprompt?: string } = {},
): SkillEnvelope {
  return skillResponse(speak(text, options));
}

export function playSkillResponse(
  url: string,
  token: string,
  offset: number,
): SkillEnvelope {
  return skillResponse({
    shouldEndSession: true,
    directives: [playDirective(url, token, offset)],
  });
}

export function stopSkillResponse(): SkillEnvelope {
  return skillResponse({
    shouldEndSession: true,
    directives: [stopDirective()],
  });
}

export function emptySkillResponse(): SkillEnvelope {
  return { version: "1.0", response: {} };
}
