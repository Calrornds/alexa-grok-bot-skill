import { afterEach, describe, expect, it, vi } from "vitest";
import { loadConfig } from "../src/config.js";
import { handleHttpRequest } from "../src/http-app.js";
import {
  GROKI_JUEGO_SPEECH,
  parseGrokiGameStart,
  TRIVIA_QUESTIONS,
  triviaAnswerMatches,
} from "../src/groki-juegos.js";
import { GROKI_NAME_VARIANTS } from "../src/groki-comandos.js";
import { GROKI_SPEECH } from "../src/groki-skill.js";
import { SPEECH } from "../src/speech.js";
import { postGrokiJuego, postGrokiTesoro } from "../src/robot-groki.js";

const GROKI_SKILL_ID = "amzn1.ask.skill.groki-skill-id";
const BOTS_SKILL_ID = "amzn1.ask.skill.test-app-id";
const BRIDGE = "https://bridge.example/alexa/canciones";
const WEBHOOK = "https://example.com/chief-hook";

function testConfig(overrides: Record<string, string | undefined> = {}) {
  return loadConfig({
    NODE_ENV: "test",
    DEV_SKIP_VERIFY: "1",
    MOCK_COS: "0",
    SKILL_APPLICATION_ID: BOTS_SKILL_ID,
    ALEXA_GROKI_SKILL_ID: GROKI_SKILL_ID,
    COS_WEBHOOK_URL: WEBHOOK,
    COS_WEBHOOK_KEY: "chief-key",
    LINXIS_WEBHOOK_URL: "https://example.com/linxis-hook",
    ROBOT_BRIDGE_URL: BRIDGE,
    ROBOT_BRIDGE_TOKEN: "bridge-token",
    CF_ACCESS_CLIENT_ID: "cf-id",
    CF_ACCESS_CLIENT_SECRET: "cf-secret",
    ...overrides,
  });
}

const DEVICE = "amzn1.ask.device.test-device";
const PAUSA_URL = "https://bridge.example/alexa/pausa";

function grokiEnvelope(options: {
  intentName?: string;
  query?: string;
  attributes?: Record<string, unknown>;
  deviceId?: string;
}) {
  return {
    version: "1.0",
    session: {
      application: { applicationId: GROKI_SKILL_ID },
      attributes: options.attributes,
    },
    context: {
      System: {
        application: { applicationId: GROKI_SKILL_ID },
        device: options.deviceId ? { deviceId: options.deviceId } : undefined,
      },
    },
    request: {
      type: "IntentRequest",
      requestId: "amzn1.echo-api.request.juego",
      timestamp: "2026-10-05T21:00:00Z",
      intent: {
        name: options.intentName ?? "GrokiCaptureIntent",
        slots: options.query
          ? { query: { name: "query", value: options.query } }
          : {},
      },
    },
  };
}

function speechText(result: {
  response: { outputSpeech?: { text?: string; ssml?: string } };
}) {
  return result.response.outputSpeech?.text ?? result.response.outputSpeech?.ssml;
}

async function postGroki(envelope: unknown, config = testConfig()) {
  const res = await handleHttpRequest(
    new Request("http://127.0.0.1/alexa-groki", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(envelope),
    }),
    config,
  );
  return {
    status: res.status,
    json: (await res.json()) as {
      sessionAttributes?: Record<string, unknown>;
      response: {
        outputSpeech?: { text?: string };
        shouldEndSession?: boolean;
        directives?: Array<{ type: string }>;
      };
    },
  };
}

function webhookCalls(spy: ReturnType<typeof vi.fn>) {
  return spy.mock.calls.filter((call) => {
    const url = String(call[0]);
    return url.includes("hook") || url.includes("webhook") || url === WEBHOOK;
  });
}

async function withFetch<T>(
  impl: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>,
  fn: (spy: ReturnType<typeof vi.fn>) => Promise<T>,
): Promise<T> {
  const spy = vi.fn(impl);
  const original = globalThis.fetch;
  globalThis.fetch = spy as unknown as typeof fetch;
  try {
    return await fn(spy);
  } finally {
    globalThis.fetch = original;
  }
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("game start phrases", () => {
  it.each([
    ["juguemos a Simón dice", "simon"],
    ["Simón dice con Groki", "simon"],
    ["juguemos trivia", "trivia"],
    ["concurso de trivia", "trivia"],
    ["trivia con Groki", "trivia"],
    ["búsqueda del tesoro", "tesoro"],
    ["juguemos a buscar el tesoro", "tesoro"],
  ] as const)("%s starts %s", (phrase, juego) => {
    expect(parseGrokiGameStart(phrase)).toBe(juego);
  });

  it.each(GROKI_NAME_VARIANTS)(
    "accepts Simon and trivia starts with name %s",
    (name) => {
      expect(parseGrokiGameStart(`Simón dice con ${name}`)).toBe("simon");
      expect(parseGrokiGameStart(`trivia con ${name}`)).toBe("trivia");
    },
  );

  it("game bridge errors keep the same spoken phrases as the Groki skill", () => {
    expect(GROKI_JUEGO_SPEECH.unavailable).toBe(GROKI_SPEECH.robotUnavailable);
    expect(GROKI_JUEGO_SPEECH.failed).toBe(GROKI_SPEECH.bridgeFailed);
    expect(GROKI_JUEGO_SPEECH.unavailable).toBe("Groki no está conectado.");
    expect(GROKI_JUEGO_SPEECH.failed).toBe("No pude hablar con Groki.");
  });
});

describe("Groki games on /alexa-groki", () => {
  it.each([
    ["juguemos a Simón dice", "simon"],
    ["juguemos trivia", "trivia"],
    ["búsqueda del tesoro", "tesoro"],
  ] as const)("%s opens a session and stores %s", async (phrase, juego) => {
    vi.spyOn(Math, "random").mockReturnValue(0.9);
    await withFetch(
      async (_input, init) => {
        const body = JSON.parse(String(init?.body ?? "{}")) as {
          juego?: string;
          orden?: string;
        };
        if (body.juego === "simon") {
          return new Response(
            JSON.stringify({
              ok: true,
              juego: "simon",
              orden: body.orden,
              equivoco: false,
            }),
            { status: 200 },
          );
        }
        return new Response("{}", { status: 200 });
      },
      async (spy) => {
        const { status, json } = await postGroki(
          grokiEnvelope({ query: phrase }),
        );
        expect(status).toBe(200);
        expect(json.response.shouldEndSession).toBe(false);
        expect(json.sessionAttributes).toMatchObject({
          juego,
          turno: juego === "simon" ? 1 : 0,
          puntaje: 0,
        });
        expect(typeof json.sessionAttributes?.pista).toBe("string");
        expect(webhookCalls(spy)).toHaveLength(0);
      },
    );
  });

  it("Simon posts a contract orden, can set equivocarse, and asks to continue", async () => {
    vi.spyOn(Math, "random").mockReturnValue(0);
    await withFetch(
      async (_input, init) => {
        const body = JSON.parse(String(init?.body ?? "{}")) as {
          orden: string;
        };
        return new Response(
          JSON.stringify({
            ok: true,
            juego: "simon",
            orden: body.orden,
            equivoco: true,
          }),
          { status: 200 },
        );
      },
      async (spy) => {
        const { json } = await postGroki(
          grokiEnvelope({ query: "juguemos a Simón dice" }),
        );
        const juegoCall = spy.mock.calls.find((call) =>
          String(call[0]).includes("/alexa/juego"),
        );
        expect(juegoCall).toBeTruthy();
        expect(String(juegoCall![0])).toBe("https://bridge.example/alexa/juego");
        const init = juegoCall![1] as RequestInit;
        expect(init.method).toBe("POST");
        expect(init.redirect).toBe("error");
        const headers = init.headers as Record<string, string>;
        expect(headers.Authorization).toBe("Bearer bridge-token");
        expect(headers["Content-Type"]).toBe("application/json");
        const body = JSON.parse(String(init.body)) as {
          juego: string;
          orden: string;
          equivocarse: boolean;
        };
        expect(body.juego).toBe("simon");
        expect([
          "saltar",
          "sentarse",
          "saludar",
          "bailar",
          "estirarse",
          "girar",
          "cara_susto",
          "cara_feliz",
          "cara_sueno",
        ]).toContain(body.orden);
        expect(body.equivocarse).toBe(true);
        expect(speechText(json)).toMatch(/vergüenza/);
        expect(speechText(json)).toMatch(/Seguimos/);
        expect(json.response.shouldEndSession).toBe(false);
        expect(webhookCalls(spy)).toHaveLength(0);
      },
    );
  });

  it("trivia covers the four topics, scores without a model, and ends after five questions", async () => {
    const temas = new Set(TRIVIA_QUESTIONS.map((item) => item.tema));
    expect(temas).toEqual(new Set(["animales", "paises", "thitos", "ciencia"]));
    expect(TRIVIA_QUESTIONS).toHaveLength(5);
    expect(triviaAnswerMatches("El Gato", 0)).toBe(true);
    expect(triviaAnswerMatches("Lima", 1)).toBe(true);

    await withFetch(
      async (_input, init) => {
        const body = JSON.parse(String(init?.body ?? "{}")) as {
          resultado: string;
        };
        return new Response(
          JSON.stringify({
            ok: true,
            juego: "trivia",
            resultado: body.resultado,
          }),
          { status: 200 },
        );
      },
      async (spy) => {
        let attributes: Record<string, unknown> | undefined;
        const start = await postGroki(grokiEnvelope({ query: "juguemos trivia" }));
        attributes = start.json.sessionAttributes;
        const answers = ["gato", "lima", "armstrong", "mercurio", "ocho"];
        let last = start.json;
        for (const answer of answers) {
          const turn = await postGroki(
            grokiEnvelope({ query: answer, attributes }),
          );
          last = turn.json;
          attributes = turn.json.sessionAttributes;
        }
        expect(speechText(last)).toMatch(/Puntaje: 5/);
        expect(last.response.shouldEndSession).toBe(true);
        const triviaBodies = spy.mock.calls
          .filter((call) => String(call[0]).includes("/alexa/juego"))
          .map((call) => JSON.parse(String((call[1] as RequestInit).body)));
        expect(triviaBodies).toHaveLength(5);
        expect(triviaBodies.every((body) => body.juego === "trivia")).toBe(true);
        expect(triviaBodies.every((body) => body.resultado === "acierto")).toBe(
          true,
        );
        expect(webhookCalls(spy)).toHaveLength(0);
      },
    );
  });

  it("trivia fallo posts resultado fallo", async () => {
    await withFetch(
      async (_input, init) => {
        const body = JSON.parse(String(init?.body ?? "{}")) as {
          resultado: string;
        };
        return new Response(
          JSON.stringify({
            ok: true,
            juego: "trivia",
            resultado: body.resultado,
          }),
          { status: 200 },
        );
      },
      async (spy) => {
        const start = await postGroki(grokiEnvelope({ query: "juguemos trivia" }));
        await postGroki(
          grokiEnvelope({
            query: "perro",
            attributes: start.json.sessionAttributes,
          }),
        );
        const body = JSON.parse(
          String((spy.mock.calls[0]![1] as RequestInit).body),
        );
        expect(body).toEqual({ juego: "trivia", resultado: "fallo" });
      },
    );
  });

  it("tesoro posts the clue on listo and follows si, no, and no_se", async () => {
    const verdicts: Array<"si" | "no" | "no_se"> = ["no", "no_se", "si"];
    await withFetch(
      async () => {
        const veredicto = verdicts.shift() ?? "si";
        return new Response(
          JSON.stringify({ veredicto, detalle: "ok" }),
          { status: 200 },
        );
      },
      async (spy) => {
        const start = await postGroki(
          grokiEnvelope({ query: "búsqueda del tesoro" }),
        );
        expect(start.json.sessionAttributes?.pista).toBe(
          "muéstrale a Groki algo azul",
        );
        const no = await postGroki(
          grokiEnvelope({
            query: "listo",
            attributes: start.json.sessionAttributes,
          }),
        );
        expect(speechText(no.json)).toMatch(/Prueba otra vez/);
        expect(no.json.sessionAttributes?.pista).toBe(
          "muéstrale a Groki algo azul",
        );
        const unknown = await postGroki(
          grokiEnvelope({
            query: "listo",
            attributes: no.json.sessionAttributes,
          }),
        );
        expect(speechText(unknown.json)).toMatch(/no pudo ver bien/);
        const yes = await postGroki(
          grokiEnvelope({
            query: "listo",
            attributes: unknown.json.sessionAttributes,
          }),
        );
        expect(speechText(yes.json)).toMatch(/Lo encontraste/);
        expect(yes.json.sessionAttributes?.turno).toBe(1);
        const tesoroCall = spy.mock.calls[0]!;
        expect(String(tesoroCall[0])).toBe("https://bridge.example/alexa/tesoro");
        expect(JSON.parse(String((tesoroCall[1] as RequestInit).body))).toEqual({
          pista: "muéstrale a Groki algo azul",
        });
        expect(webhookCalls(spy)).toHaveLength(0);
      },
    );
  });

  it("tesoro ends after three found clues", async () => {
    await withFetch(
      async () =>
        new Response(JSON.stringify({ veredicto: "si", detalle: "ok" }), {
          status: 200,
        }),
      async () => {
        let attributes = (
          await postGroki(grokiEnvelope({ query: "juguemos a buscar el tesoro" }))
        ).json.sessionAttributes;
        let last;
        for (let i = 0; i < 3; i += 1) {
          last = await postGroki(grokiEnvelope({ query: "listo", attributes }));
          attributes = last.json.sessionAttributes;
        }
        expect(speechText(last!.json)).toMatch(/Puntaje: 3/);
        expect(last!.json.response.shouldEndSession).toBe(true);
      },
    );
  });

  it.each(["para", "terminar", "ya no"])(
    "%s closes the game with the score",
    async (phrase) => {
      const start = await postGroki(grokiEnvelope({ query: "juguemos trivia" }));
      const stopped = await postGroki(
        grokiEnvelope({
          query: phrase,
          attributes: start.json.sessionAttributes,
        }),
      );
      expect(speechText(stopped.json)).toMatch(/Puntaje: 0/);
      expect(stopped.json.response.shouldEndSession).toBe(true);
    },
  );

  it("AMAZON.StopIntent closes a game with the score", async () => {
    const start = await postGroki(grokiEnvelope({ query: "juguemos trivia" }));
    const stopped = await postGroki(
      grokiEnvelope({
        intentName: "AMAZON.StopIntent",
        attributes: start.json.sessionAttributes,
      }),
    );
    expect(speechText(stopped.json)).toMatch(/Puntaje: 0/);
    expect(stopped.json.response.shouldEndSession).toBe(true);
  });

  it("Resume during an open game repeats the current trivia question", async () => {
    const start = await postGroki(grokiEnvelope({ query: "juguemos trivia" }));
    const resumed = await postGroki(
      grokiEnvelope({
        intentName: "AMAZON.ResumeIntent",
        attributes: start.json.sessionAttributes,
      }),
    );
    expect(speechText(resumed.json)).toBe(TRIVIA_QUESTIONS[0]!.pregunta);
    expect(resumed.json.response.shouldEndSession).toBe(false);
    expect(resumed.json.sessionAttributes).toEqual(start.json.sessionAttributes);
  });

  it("help during a game repeats the rules and keeps the session", async () => {
    const start = await postGroki(grokiEnvelope({ query: "juguemos trivia" }));
    const help = await postGroki(
      grokiEnvelope({
        intentName: "AMAZON.HelpIntent",
        attributes: start.json.sessionAttributes,
      }),
    );
    expect(speechText(help.json)).toMatch(/cinco preguntas/);
    expect(help.json.response.shouldEndSession).toBe(false);
    expect(help.json.sessionAttributes?.juego).toBe("trivia");
  });

  it("503, missing bridge, timeout, and off-contract keep the session and never wake a bot", async () => {
    await withFetch(
      async () =>
        new Response(JSON.stringify({ ok: false, error: "robot_unavailable" }), {
          status: 503,
        }),
      async (spy) => {
        const { json } = await postGroki(
          grokiEnvelope({ query: "juguemos a Simón dice" }),
        );
        expect(speechText(json)).toBe("Groki no está conectado.");
        expect(json.response.shouldEndSession).toBe(false);
        expect(webhookCalls(spy)).toHaveLength(0);
      },
    );

    await withFetch(async () => new Response("{}", { status: 200 }), async (spy) => {
      const { json } = await postGroki(
        grokiEnvelope({ query: "juguemos a Simón dice" }),
        testConfig({ ROBOT_BRIDGE_URL: undefined }),
      );
      expect(speechText(json)).toBe("No pude hablar con Groki.");
      expect(json.response.shouldEndSession).toBe(false);
      expect(spy).not.toHaveBeenCalled();
    });

    await withFetch(async () => {
      const err = new Error("aborted");
      err.name = "AbortError";
      throw err;
    }, async (spy) => {
      const { json } = await postGroki(
        grokiEnvelope({ query: "juguemos a Simón dice" }),
      );
      expect(speechText(json)).toBe("No pude hablar con Groki.");
      expect(json.response.shouldEndSession).toBe(false);
      expect(webhookCalls(spy)).toHaveLength(0);
    });

    await withFetch(
      async () => new Response(JSON.stringify({ ok: true }), { status: 200 }),
      async (spy) => {
        const { json } = await postGroki(
          grokiEnvelope({ query: "juguemos a Simón dice" }),
        );
        expect(speechText(json)).toBe("No pude hablar con Groki.");
        expect(json.response.shouldEndSession).toBe(false);
        expect(webhookCalls(spy)).toHaveLength(0);
      },
    );
  });

  it("functions 1-4 still work outside a game", async () => {
    await withFetch(
      async () =>
        new Response(JSON.stringify({ ok: true, accion: "saludar" }), {
          status: 200,
        }),
      async (spy) => {
        const { json } = await postGroki(
          grokiEnvelope({ query: "dile a Groki que salude" }),
        );
        expect(speechText(json)).toBe("¡Listo, Groki te saluda!");
        expect(String(spy.mock.calls[0]![0])).toBe(
          "https://bridge.example/alexa/accion",
        );
      },
    );
  });

  it("game phrases on /alexa still wake Chief", async () => {
    await withFetch(async () => new Response("{}", { status: 200 }), async (spy) => {
      const res = await handleHttpRequest(
        new Request("http://127.0.0.1/alexa", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            version: "1.0",
            session: { application: { applicationId: BOTS_SKILL_ID } },
            context: {
              System: { application: { applicationId: BOTS_SKILL_ID } },
            },
            request: {
              type: "IntentRequest",
              intent: {
                name: "AskIntent",
                slots: { query: { name: "query", value: "juguemos trivia" } },
              },
            },
          }),
        }),
        testConfig(),
      );
      const json = (await res.json()) as {
        response: { outputSpeech?: { text?: string } };
      };
      expect(json.response.outputSpeech?.text).toBe(
        "Listo, Chief ya está en eso.",
      );
      expect(String(spy.mock.calls[0]![0])).toBe(WEBHOOK);
      expect(SPEECH.welcome).toBe("Chief aquí. ¿Qué necesitas?");
    });
  });
});

describe("CAL-1324 characterization", () => {
  const bridge = {
    url: BRIDGE,
    token: "bridge-token",
    cfAccessClientId: "cf-id",
    cfAccessClientSecret: "cf-secret",
  };

  it("juego and tesoro POST map 429, 503, other errors, and invalid payloads", async () => {
    const cases: Array<{ status: number; body: unknown; reason: string }> = [
      { status: 429, body: { ok: false, error: "rate_limited" }, reason: "failed" },
      { status: 503, body: { ok: false, error: "robot_unavailable" }, reason: "unavailable" },
      { status: 503, body: { ok: false, error: "busy" }, reason: "failed" },
      { status: 500, body: { ok: false }, reason: "failed" },
      { status: 200, body: { ok: true }, reason: "failed" },
    ];
    for (const item of cases) {
      const juego = await postGrokiJuego(
        bridge,
        { juego: "trivia", resultado: "acierto" },
        6000,
        async () => new Response(JSON.stringify(item.body), { status: item.status }),
      );
      const tesoro = await postGrokiTesoro(
        bridge,
        "muéstrale a Groki algo azul",
        6000,
        async () => new Response(JSON.stringify(item.body), { status: item.status }),
      );
      expect(juego).toEqual({ ok: false, reason: item.reason });
      expect(tesoro).toEqual({ ok: false, reason: item.reason });
    }
  });
});

describe("CAL-1327 game pause", () => {
  function pausaStore() {
    const saved = new Map<string, unknown>();
    return {
      savedFor(aparato: string) {
        return saved.get(aparato) ?? null;
      },
      get saved() {
        return saved.get(DEVICE) ?? null;
      },
      handle(input: RequestInfo | URL, init?: RequestInit) {
        if (String(input) !== PAUSA_URL) {
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }
        const body = JSON.parse(String(init?.body)) as {
          accion: string;
          aparato: string;
          pausa?: unknown;
        };
        if (body.accion === "guardar") {
          saved.set(body.aparato, body.pausa ?? null);
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }
        if (body.accion === "leer") {
          return new Response(
            JSON.stringify({ ok: true, pausa: saved.get(body.aparato) ?? null }),
            { status: 200 },
          );
        }
        saved.delete(body.aparato);
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      },
    };
  }

  it("Pause during trivia saves turno, puntaje, and pista, then closes without AudioPlayer.Stop", async () => {
    const store = pausaStore();
    await withFetch(async (input, init) => store.handle(input, init), async (spy) => {
      const start = await postGroki(grokiEnvelope({ query: "juguemos trivia" }));
      const paused = await postGroki(
        grokiEnvelope({
          intentName: "AMAZON.PauseIntent",
          attributes: start.json.sessionAttributes,
          deviceId: DEVICE,
        }),
      );
      expect(speechText(paused.json)).toBe("En pausa.");
      expect(paused.json.response.shouldEndSession).toBe(true);
      expect(paused.json.response.directives).toBeUndefined();
      expect(paused.json.sessionAttributes?.juego).toBeUndefined();
      const guardar = spy.mock.calls.find((call) => String(call[0]) === PAUSA_URL);
      expect(JSON.parse(String((guardar![1] as RequestInit).body))).toEqual({
        accion: "guardar",
        aparato: DEVICE,
        pausa: {
          tipo: "juego",
          juego: "trivia",
          turno: 0,
          puntaje: 0,
          pista: "0",
        },
      });
      expect(
        spy.mock.calls.some((call) => String(call[0]).includes("/alexa/juego")),
      ).toBe(false);
    });
  });

  it("Resume after a closed trivia session repeats the saved question", async () => {
    const store = pausaStore();
    await withFetch(async (input, init) => store.handle(input, init), async () => {
      const start = await postGroki(grokiEnvelope({ query: "juguemos trivia" }));
      await postGroki(
        grokiEnvelope({
          intentName: "AMAZON.PauseIntent",
          attributes: start.json.sessionAttributes,
          deviceId: DEVICE,
        }),
      );
      const resumed = await postGroki(
        grokiEnvelope({
          intentName: "AMAZON.ResumeIntent",
          deviceId: DEVICE,
        }),
      );
      expect(speechText(resumed.json)).toBe(TRIVIA_QUESTIONS[0]!.pregunta);
      expect(resumed.json.response.shouldEndSession).toBe(false);
      expect(resumed.json.sessionAttributes).toEqual({
        juego: "trivia",
        turno: 0,
        puntaje: 0,
        pista: "0",
      });
      expect(store.saved).toBeNull();
    });
  });

  it("Stop and Cancel on a saved game pause speak the score and delete the pause", async () => {
    for (const intentName of ["AMAZON.StopIntent", "AMAZON.CancelIntent"]) {
      const store = pausaStore();
      await withFetch(async (input, init) => store.handle(input, init), async () => {
        const start = await postGroki(grokiEnvelope({ query: "juguemos trivia" }));
        await postGroki(
          grokiEnvelope({
            intentName: "AMAZON.PauseIntent",
            attributes: start.json.sessionAttributes,
            deviceId: DEVICE,
          }),
        );
        const ended = await postGroki(
          grokiEnvelope({ intentName, deviceId: DEVICE }),
        );
        expect(speechText(ended.json)).toMatch(/Puntaje: 0/);
        expect(ended.json.response.shouldEndSession).toBe(true);
        expect(store.saved).toBeNull();
      });
    }
  });

  it("Cancel during an open game ends it with the score", async () => {
    const start = await postGroki(grokiEnvelope({ query: "juguemos trivia" }));
    const ended = await postGroki(
      grokiEnvelope({
        intentName: "AMAZON.CancelIntent",
        attributes: start.json.sessionAttributes,
      }),
    );
    expect(speechText(ended.json)).toMatch(/Puntaje: 0/);
    expect(ended.json.response.shouldEndSession).toBe(true);
  });

  it("a failed pause save keeps the trivia session open", async () => {
    await withFetch(
      async (input) => {
        if (String(input) === PAUSA_URL) {
          return new Response("nope", { status: 500 });
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      },
      async () => {
        const start = await postGroki(grokiEnvelope({ query: "juguemos trivia" }));
        const paused = await postGroki(
          grokiEnvelope({
            intentName: "AMAZON.PauseIntent",
            attributes: start.json.sessionAttributes,
            deviceId: DEVICE,
          }),
        );
        expect(speechText(paused.json)).toBe(
          "No pude guardar la pausa. Seguimos aquí. Di «para» si quieres terminar.",
        );
        expect(paused.json.response.shouldEndSession).toBe(false);
        expect(paused.json.sessionAttributes?.juego).toBe("trivia");
      },
    );
  });

  it("Pause without deviceId keeps the game and does not call the bridge pause route", async () => {
    await withFetch(
      async () => new Response(JSON.stringify({ ok: true }), { status: 200 }),
      async (spy) => {
        const start = await postGroki(grokiEnvelope({ query: "juguemos trivia" }));
        const paused = await postGroki(
          grokiEnvelope({
            intentName: "AMAZON.PauseIntent",
            attributes: start.json.sessionAttributes,
          }),
        );
        expect(speechText(paused.json)).toBe(
          "No pude guardar la pausa. Seguimos aquí. Di «para» si quieres terminar.",
        );
        expect(paused.json.sessionAttributes?.juego).toBe("trivia");
        expect(spy.mock.calls.some((call) => String(call[0]) === PAUSA_URL)).toBe(
          false,
        );
      },
    );
  });

  it("opening trivia deletes a saved pause for that device", async () => {
    const store = pausaStore();
    await withFetch(async (input, init) => store.handle(input, init), async (spy) => {
      const start = await postGroki(grokiEnvelope({ query: "juguemos trivia" }));
      await postGroki(
        grokiEnvelope({
          intentName: "AMAZON.PauseIntent",
          attributes: start.json.sessionAttributes,
          deviceId: DEVICE,
        }),
      );
      await postGroki(
        grokiEnvelope({ query: "juguemos trivia", deviceId: DEVICE }),
      );
      expect(store.saved).toBeNull();
      expect(
        spy.mock.calls.some((call) => {
          if (String(call[0]) !== PAUSA_URL) return false;
          const body = JSON.parse(String((call[1] as RequestInit).body)) as {
            accion: string;
          };
          return body.accion === "borrar";
        }),
      ).toBe(true);
    });
  });

  it("Resume after trivia turn 1 repeats the second question", async () => {
    const store = pausaStore();
    await withFetch(
      async (input, init) => {
        if (String(input) === PAUSA_URL) return store.handle(input, init);
        const body = JSON.parse(String(init?.body ?? "{}")) as {
          juego?: string;
          resultado?: string;
        };
        if (body.juego === "trivia") {
          return new Response(
            JSON.stringify({
              ok: true,
              juego: "trivia",
              resultado: body.resultado,
            }),
            { status: 200 },
          );
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      },
      async () => {
        const start = await postGroki(grokiEnvelope({ query: "juguemos trivia" }));
        const next = await postGroki(
          grokiEnvelope({
            query: "gato",
            attributes: start.json.sessionAttributes,
            deviceId: DEVICE,
          }),
        );
        expect(next.json.sessionAttributes?.turno).toBe(1);
        await postGroki(
          grokiEnvelope({
            intentName: "AMAZON.PauseIntent",
            attributes: next.json.sessionAttributes,
            deviceId: DEVICE,
          }),
        );
        const resumed = await postGroki(
          grokiEnvelope({
            intentName: "AMAZON.ResumeIntent",
            deviceId: DEVICE,
          }),
        );
        expect(speechText(resumed.json)).toBe(TRIVIA_QUESTIONS[1]!.pregunta);
        expect(resumed.json.sessionAttributes).toEqual({
          juego: "trivia",
          turno: 1,
          puntaje: 1,
          pista: "1",
        });
        expect(store.saved).toBeNull();
      },
    );
  });

  it("Resume of tesoro and Simon dice repeats the saved prompt", async () => {
    for (const saved of [
      {
        tipo: "juego" as const,
        juego: "tesoro" as const,
        turno: 0,
        puntaje: 0,
        pista: "muéstrale a Groki algo azul",
      },
      {
        tipo: "juego" as const,
        juego: "simon" as const,
        turno: 1,
        puntaje: 0,
        pista: "",
      },
    ]) {
      await withFetch(
        async (input, init) => {
          if (String(input) !== PAUSA_URL) {
            return new Response(JSON.stringify({ ok: true }), { status: 200 });
          }
          const body = JSON.parse(String(init?.body)) as { accion: string };
          if (body.accion === "leer") {
            return new Response(JSON.stringify({ ok: true, pausa: saved }), {
              status: 200,
            });
          }
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        },
        async () => {
          const resumed = await postGroki(
            grokiEnvelope({
              intentName: "AMAZON.ResumeIntent",
              deviceId: DEVICE,
            }),
          );
          if (saved.juego === "tesoro") {
            expect(speechText(resumed.json)).toBe(saved.pista);
          } else {
            expect(speechText(resumed.json)).toBe(
              `${GROKI_JUEGO_SPEECH.simonHelp} ¿Seguimos?`,
            );
          }
          expect(resumed.json.sessionAttributes?.juego).toBe(saved.juego);
        },
      );
    }
  });

  it("Stop of an open game deletes an old saved pause", async () => {
    const store = pausaStore();
    await withFetch(async (input, init) => store.handle(input, init), async () => {
      const start = await postGroki(
        grokiEnvelope({ query: "juguemos trivia", deviceId: DEVICE }),
      );
      await postGroki(
        grokiEnvelope({
          intentName: "AMAZON.PauseIntent",
          attributes: start.json.sessionAttributes,
          deviceId: DEVICE,
        }),
      );
      const again = await postGroki(
        grokiEnvelope({ query: "juguemos trivia", deviceId: DEVICE }),
      );
      expect(store.saved).toBeNull();
      await postGroki(
        grokiEnvelope({
          intentName: "AMAZON.PauseIntent",
          attributes: again.json.sessionAttributes,
          deviceId: DEVICE,
        }),
      );
      const ended = await postGroki(
        grokiEnvelope({
          intentName: "AMAZON.StopIntent",
          attributes: again.json.sessionAttributes,
          deviceId: DEVICE,
        }),
      );
      expect(speechText(ended.json)).toMatch(/Puntaje: 0/);
      expect(store.saved).toBeNull();
    });
  });

  it("a pause saved on one device is not read on another", async () => {
    const store = pausaStore();
    const other = "amzn1.ask.device.other-device";
    await withFetch(async (input, init) => store.handle(input, init), async () => {
      const start = await postGroki(grokiEnvelope({ query: "juguemos trivia" }));
      await postGroki(
        grokiEnvelope({
          intentName: "AMAZON.PauseIntent",
          attributes: start.json.sessionAttributes,
          deviceId: DEVICE,
        }),
      );
      const resumed = await postGroki(
        grokiEnvelope({
          intentName: "AMAZON.ResumeIntent",
          deviceId: other,
        }),
      );
      expect(speechText(resumed.json)).not.toBe(TRIVIA_QUESTIONS[0]!.pregunta);
      expect(store.savedFor(DEVICE)).toEqual({
        tipo: "juego",
        juego: "trivia",
        turno: 0,
        puntaje: 0,
        pista: "0",
      });
      expect(store.savedFor(other)).toBeNull();
    });
  });

  it("ending trivia with para deletes a pause left after a failed start delete", async () => {
    let saved: unknown = {
      tipo: "juego",
      juego: "trivia",
      turno: 0,
      puntaje: 0,
      pista: "0",
    };
    await withFetch(
      async (input, init) => {
        if (String(input) === PAUSA_URL) {
          const body = JSON.parse(String(init?.body)) as { accion: string };
          if (body.accion === "borrar") {
            if (saved) {
              saved = null;
              return new Response(JSON.stringify({ ok: true }), { status: 200 });
            }
            return new Response("nope", { status: 500 });
          }
          return new Response(JSON.stringify({ ok: true, pausa: saved }), {
            status: 200,
          });
        }
        const body = JSON.parse(String(init?.body ?? "{}")) as {
          juego?: string;
          resultado?: string;
        };
        if (body.juego === "trivia") {
          return new Response(
            JSON.stringify({
              ok: true,
              juego: "trivia",
              resultado: body.resultado,
            }),
            { status: 200 },
          );
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      },
      async () => {
        const start = await postGroki(
          grokiEnvelope({ query: "juguemos trivia", deviceId: DEVICE }),
        );
        saved = {
          tipo: "juego",
          juego: "trivia",
          turno: 0,
          puntaje: 0,
          pista: "0",
        };
        const ended = await postGroki(
          grokiEnvelope({
            query: "para",
            attributes: start.json.sessionAttributes,
            deviceId: DEVICE,
          }),
        );
        expect(speechText(ended.json)).toMatch(/Puntaje:/);
        expect(ended.json.response.shouldEndSession).toBe(true);
        expect(saved).toBeNull();
      },
    );
  });
});
