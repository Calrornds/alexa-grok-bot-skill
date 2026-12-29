import type { AppConfig } from "./config.js";
import { foldSpoken, NAME_PATTERN } from "./groki-comandos.js";
import {
  postGrokiJuego,
  postGrokiTesoro,
  SIMON_ORDENES,
  type SimonOrden,
} from "./robot-groki.js";
import { GROKI_BRIDGE_SPEECH, grokiBridgeFailureSpeech } from "./speech.js";

export type GrokiJuegoId = "simon" | "trivia" | "tesoro";

export type GrokiJuegoState = {
  juego: GrokiJuegoId;
  turno: number;
  puntaje: number;
  pista: string;
};

export type GrokiJuegoTurnResult = {
  speech: string;
  endSession: boolean;
  state: GrokiJuegoState | undefined;
  reprompt?: string;
};

const SIMON_SPOKEN: Record<SimonOrden, string> = {
  saltar: "salta",
  sentarse: "siéntate",
  saludar: "saluda",
  bailar: "baila",
  estirarse: "estírate",
  girar: "gira",
  cara_susto: "pon cara de susto",
  cara_feliz: "pon cara feliz",
  cara_sueno: "pon cara de sueño",
};

export const TRIVIA_QUESTIONS = [
  {
    tema: "animales",
    pregunta: "¿Qué animal dice miau?",
    respuestas: ["gato", "el gato", "gata"],
  },
  {
    tema: "paises",
    pregunta: "¿Cuál es la capital de Perú?",
    respuestas: ["lima"],
  },
  {
    tema: "thitos",
    pregunta: "¿Quién fue el primer hombre en la Luna?",
    respuestas: ["neil armstrong", "armstrong"],
  },
  {
    tema: "ciencia",
    pregunta: "¿Qué planeta está más cerca del Sol?",
    respuestas: ["mercurio"],
  },
  {
    tema: "animales",
    pregunta: "¿Cuántas patas tiene una araña?",
    respuestas: ["ocho", "8"],
  },
] as const;

export const TESORO_PISTAS = [
  "muéstrale a Groki algo azul",
  "muéstrale a Groki un juguete",
  "muéstrale a Groki algo rojo",
] as const;

export const GROKI_JUEGO_SPEECH = {
  simonHelp:
    "Jugamos a Simón dice. Groki hace la orden. A veces la orden no trae Simón dice. Di sí para seguir, o para para terminar.",
  triviaHelp:
    "Concurso de trivia. Son cinco preguntas. Responde en voz alta. Di para para terminar.",
  tesoroHelp:
    "Búsqueda del tesoro. Trae lo que pide la pista y di listo. Son tres pistas. Di para para terminar.",
  unavailable: GROKI_BRIDGE_SPEECH.robotUnavailable,
  failed: GROKI_BRIDGE_SPEECH.bridgeFailed,
} as const;

export function parseGrokiGameStart(spoken: string): GrokiJuegoId | undefined {
  const folded = foldSpoken(spoken);
  if (!folded) return undefined;
  if (
    /\b(?:juguemos a )?simon dice\b/.test(folded) ||
    new RegExp(`\\bsimon dice con (?:${NAME_PATTERN})\\b`).test(folded)
  ) {
    return "simon";
  }
  if (
    /\b(?:juguemos(?: a)? trivia|concurso de trivia)\b/.test(folded) ||
    new RegExp(`\\btrivia con (?:${NAME_PATTERN})\\b`).test(folded)
  ) {
    return "trivia";
  }
  if (
    /\bbusqueda del tesoro\b/.test(folded) ||
    /\bjuguemos a buscar el tesoro\b/.test(folded)
  ) {
    return "tesoro";
  }
  return undefined;
}

export function isGrokiGameStop(spoken: string): boolean {
  const folded = foldSpoken(spoken);
  return folded === "para" || folded === "terminar" || folded === "ya no";
}

export function isGrokiGameContinue(spoken: string): boolean {
  const folded = foldSpoken(spoken);
  return (
    folded === "si" ||
    folded === "seguimos" ||
    folded === "sigue" ||
    folded === "otra" ||
    folded === "dale"
  );
}

export function isGrokiTesoroReady(spoken: string): boolean {
  return foldSpoken(spoken) === "listo";
}

export function readGrokiJuegoState(
  attributes: Record<string, unknown> | undefined,
): GrokiJuegoState | undefined {
  if (!attributes) return undefined;
  const juego = attributes.juego;
  if (juego !== "simon" && juego !== "trivia" && juego !== "tesoro") {
    return undefined;
  }
  const turno = attributes.turno;
  const puntaje = attributes.puntaje;
  const pista = attributes.pista;
  if (typeof turno !== "number" || typeof puntaje !== "number") return undefined;
  if (typeof pista !== "string") return undefined;
  return { juego, turno, puntaje, pista };
}

export function grokiJuegoAttributes(
  state: GrokiJuegoState | undefined,
): Record<string, unknown> | undefined {
  if (!state) return undefined;
  return {
    juego: state.juego,
    turno: state.turno,
    puntaje: state.puntaje,
    pista: state.pista,
  };
}

export function resumePromptForGame(state: GrokiJuegoState): {
  speech: string;
  reprompt: string;
} {
  switch (state.juego) {
    case "trivia": {
      const pregunta = triviaQuestion(state.turno).pregunta;
      return { speech: pregunta, reprompt: pregunta };
    }
    case "tesoro":
      return { speech: state.pista, reprompt: state.pista };
    case "simon":
      return {
        speech: `${helpForGame("simon")} ¿Seguimos?`,
        reprompt: "¿Seguimos?",
      };
    default: {
      const exhaustive: never = state.juego;
      return exhaustive;
    }
  }
}

export function helpForGame(juego: GrokiJuegoId): string {
  switch (juego) {
    case "simon":
      return GROKI_JUEGO_SPEECH.simonHelp;
    case "trivia":
      return GROKI_JUEGO_SPEECH.triviaHelp;
    case "tesoro":
      return GROKI_JUEGO_SPEECH.tesoroHelp;
    default: {
      const exhaustive: never = juego;
      return exhaustive;
    }
  }
}

function pickSimon(random: () => number): {
  orden: SimonOrden;
  diceSimon: boolean;
  equivocarse: boolean;
} {
  const orden = SIMON_ORDENES[Math.floor(random() * SIMON_ORDENES.length)]!;
  const diceSimon = random() >= 0.35;
  const equivocarse = !diceSimon && random() < 0.5;
  return { orden, diceSimon, equivocarse };
}

function simonPrompt(orden: SimonOrden, diceSimon: boolean): string {
  const action = SIMON_SPOKEN[orden];
  return diceSimon ? `Simón dice: ${action}.` : `${action}.`;
}

function triviaQuestion(turno: number) {
  return TRIVIA_QUESTIONS[turno] ?? TRIVIA_QUESTIONS[0]!;
}

export function triviaAnswerMatches(spoken: string, turno: number): boolean {
  const folded = foldSpoken(spoken);
  return triviaQuestion(turno).respuestas.some(
    (answer) => foldSpoken(answer) === folded,
  );
}

async function playSimonRound(
  config: AppConfig,
  state: GrokiJuegoState,
  random: () => number,
): Promise<GrokiJuegoTurnResult> {
  const pick = pickSimon(random);
  const posted = await postGrokiJuego(
    config.robotBridge,
    { juego: "simon", orden: pick.orden, equivocarse: pick.equivocarse },
    config.cosWebhookTimeoutMs,
  );
  if (!posted.ok) {
    return {
      speech: grokiBridgeFailureSpeech(posted.reason),
      endSession: false,
      state,
      reprompt: "¿Seguimos?",
    };
  }
  const comment = posted.equivoco
    ? " Groki se equivocó y puso cara de vergüenza."
    : "";
  const speech = `${simonPrompt(pick.orden, pick.diceSimon)}${comment} ¿Seguimos?`;
  return {
    speech,
    endSession: false,
    state: { ...state, pista: pick.orden },
    reprompt: "¿Seguimos?",
  };
}

export async function startGrokiGame(
  config: AppConfig,
  juego: GrokiJuegoId,
  random: () => number = Math.random,
): Promise<GrokiJuegoTurnResult> {
  switch (juego) {
    case "simon": {
      const started = await playSimonRound(
        config,
        { juego: "simon", turno: 1, puntaje: 0, pista: "" },
        random,
      );
      if (!started.state || started.speech === GROKI_JUEGO_SPEECH.unavailable || started.speech === GROKI_JUEGO_SPEECH.failed) {
        return started;
      }
      return {
        ...started,
        speech: `Jugamos a Simón dice. ${started.speech}`,
      };
    }
    case "trivia": {
      const question = triviaQuestion(0);
      return {
        speech: `Concurso de trivia. ${question.pregunta}`,
        endSession: false,
        state: { juego: "trivia", turno: 0, puntaje: 0, pista: "0" },
        reprompt: question.pregunta,
      };
    }
    case "tesoro": {
      const pista = TESORO_PISTAS[0]!;
      return {
        speech: `Búsqueda del tesoro. ${pista}. Cuando lo tengas, di listo.`,
        endSession: false,
        state: { juego: "tesoro", turno: 0, puntaje: 0, pista },
        reprompt: pista,
      };
    }
    default: {
      const exhaustive: never = juego;
      return exhaustive;
    }
  }
}

function endGame(state: GrokiJuegoState): GrokiJuegoTurnResult {
  return {
    speech: `Juego terminado. Puntaje: ${state.puntaje}.`,
    endSession: true,
    state: undefined,
  };
}

async function turnTrivia(
  config: AppConfig,
  state: GrokiJuegoState,
  spoken: string,
): Promise<GrokiJuegoTurnResult> {
  const acierto = triviaAnswerMatches(spoken, state.turno);
  const posted = await postGrokiJuego(
    config.robotBridge,
    { juego: "trivia", resultado: acierto ? "acierto" : "fallo" },
    config.cosWebhookTimeoutMs,
  );
  if (!posted.ok) {
    return {
      speech: grokiBridgeFailureSpeech(posted.reason),
      endSession: false,
      state,
      reprompt: triviaQuestion(state.turno).pregunta,
    };
  }
  const puntaje = state.puntaje + (acierto ? 1 : 0);
  const verdict = acierto ? "¡Bien!" : "Casi. Esa no era.";
  const nextTurn = state.turno + 1;
  if (nextTurn >= TRIVIA_QUESTIONS.length) {
    return {
      speech: `${verdict} Fin de la trivia. Puntaje: ${puntaje} de ${TRIVIA_QUESTIONS.length}.`,
      endSession: true,
      state: undefined,
    };
  }
  const next = triviaQuestion(nextTurn);
  return {
    speech: `${verdict} ${next.pregunta}`,
    endSession: false,
    state: {
      juego: "trivia",
      turno: nextTurn,
      puntaje,
      pista: String(nextTurn),
    },
    reprompt: next.pregunta,
  };
}

async function turnTesoro(
  config: AppConfig,
  state: GrokiJuegoState,
  spoken: string,
): Promise<GrokiJuegoTurnResult> {
  if (!isGrokiTesoroReady(spoken)) {
    return {
      speech: `Cuando lo tengas, di listo. ${state.pista}.`,
      endSession: false,
      state,
      reprompt: state.pista,
    };
  }
  const posted = await postGrokiTesoro(
    config.robotBridge,
    state.pista,
    config.cosWebhookTimeoutMs,
  );
  if (!posted.ok) {
    return {
      speech: grokiBridgeFailureSpeech(posted.reason),
      endSession: false,
      state,
      reprompt: state.pista,
    };
  }
  switch (posted.veredicto) {
    case "si": {
      const puntaje = state.puntaje + 1;
      const nextTurn = state.turno + 1;
      if (nextTurn >= TESORO_PISTAS.length) {
        return {
          speech: `¡Lo encontraste! Fin del tesoro. Puntaje: ${puntaje} de ${TESORO_PISTAS.length}.`,
          endSession: true,
          state: undefined,
        };
      }
      const pista = TESORO_PISTAS[nextTurn]!;
      return {
        speech: `¡Lo encontraste! ${pista}. Cuando lo tengas, di listo.`,
        endSession: false,
        state: { juego: "tesoro", turno: nextTurn, puntaje, pista },
        reprompt: pista,
      };
    }
    case "no":
      return {
        speech: `Casi. Prueba otra vez. ${state.pista}.`,
        endSession: false,
        state,
        reprompt: state.pista,
      };
    case "no_se":
      return {
        speech: `Groki no pudo ver bien. ${state.pista}.`,
        endSession: false,
        state,
        reprompt: state.pista,
      };
    default: {
      const exhaustive: never = posted.veredicto;
      return exhaustive;
    }
  }
}

async function turnSimon(
  config: AppConfig,
  state: GrokiJuegoState,
  spoken: string,
  random: () => number,
): Promise<GrokiJuegoTurnResult> {
  if (!isGrokiGameContinue(spoken)) {
    return {
      speech: "Di sí para seguir, o para para terminar.",
      endSession: false,
      state,
      reprompt: "¿Seguimos?",
    };
  }
  return playSimonRound(
    config,
    {
      juego: "simon",
      turno: state.turno + 1,
      puntaje: state.puntaje + 1,
      pista: state.pista,
    },
    random,
  );
}

export async function playGrokiGameTurn(
  config: AppConfig,
  state: GrokiJuegoState,
  spoken: string,
  random: () => number = Math.random,
): Promise<GrokiJuegoTurnResult> {
  if (isGrokiGameStop(spoken)) return endGame(state);
  switch (state.juego) {
    case "simon":
      return turnSimon(config, state, spoken, random);
    case "trivia":
      return turnTrivia(config, state, spoken);
    case "tesoro":
      return turnTesoro(config, state, spoken);
    default: {
      const exhaustive: never = state.juego;
      return exhaustive;
    }
  }
}
