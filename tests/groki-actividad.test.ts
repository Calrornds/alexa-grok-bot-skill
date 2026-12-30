import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadConfig } from "../src/config.js";
import { handleHttpRequest } from "../src/http-app.js";
import { GROKI_SPEECH } from "../src/groki-skill.js";
import { postGrokiActividad, postGrokiPausa } from "../src/robot-groki.js";

const __dirname = dirname(fileURLToPath(import.meta.url));

const BOTS_SKILL_ID = "amzn1.ask.skill.test-app-id";
const GROKI_SKILL_ID = "amzn1.ask.skill.groki-skill-id";
const BRIDGE = "https://bridge.example/alexa/canciones";
const WEBHOOK = "https://example.com/chief-hook";
const ACTIVIDAD_URL = "https://bridge.example/alexa/actividad";

const ASK_RESPUESTA = "Di respondo y luego tu respuesta.";
const ASK_NOMBRE = "Di soy y luego tu nombre.";
const NEED_OPEN = "Primero hay que abrir la actividad.";

function testConfig(overrides: Record<string, string | undefined> = {}) {
  return loadConfig({
    NODE_ENV: "test",
    DEV_SKIP_VERIFY: "1",
    MOCK_COS: "0",
    PORT: "43127",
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

function grokiEnvelope(options: {
  intentName?: string;
  query?: string;
  SearchQuery?: string;
  perfil?: string;
  respuesta?: string;
  cara?: string;
  aviso?: string;
  pedido?: string;
  attributes?: Record<string, unknown>;
  deviceId?: string;
}) {
  const slots: Record<string, { name: string; value?: string }> = {};
  if (options.query !== undefined) {
    slots.query = { name: "query", value: options.query };
  }
  if (options.SearchQuery !== undefined) {
    slots.SearchQuery = { name: "SearchQuery", value: options.SearchQuery };
  }
  if (options.perfil !== undefined) {
    slots.perfil = { name: "perfil", value: options.perfil };
  }
  if (options.respuesta !== undefined) {
    slots.respuesta = { name: "respuesta", value: options.respuesta };
  }
  if (options.cara !== undefined) {
    slots.cara = { name: "cara", value: options.cara };
  }
  if (options.aviso !== undefined) {
    slots.aviso = { name: "aviso", value: options.aviso };
  }
  if (options.pedido !== undefined) {
    slots.pedido = { name: "pedido", value: options.pedido };
  }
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
      requestId: "amzn1.echo-api.request.actividad",
      timestamp: "2026-10-05T21:00:00Z",
      intent: options.intentName
        ? { name: options.intentName, slots }
        : undefined,
    },
  };
}

function speechText(result: {
  response: { outputSpeech?: { text?: string; ssml?: string } };
}) {
  return result.response.outputSpeech?.text ?? result.response.outputSpeech?.ssml;
}

function repromptText(result: {
  response: { reprompt?: { outputSpeech?: { text?: string } } };
}) {
  return result.response.reprompt?.outputSpeech?.text;
}

async function postGroki(
  envelope: unknown,
  config = testConfig(),
): Promise<{
  status: number;
  json: {
    sessionAttributes?: Record<string, unknown>;
    response: {
      outputSpeech?: { text?: string };
      shouldEndSession?: boolean;
      reprompt?: { outputSpeech?: { text?: string } };
    };
  };
}> {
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
        reprompt?: { outputSpeech?: { text?: string } };
      };
    },
  };
}

function webhookCalls(spy: ReturnType<typeof vi.fn>): unknown[] {
  return spy.mock.calls.filter((call) => {
    const url = String(call[0]);
    return url.includes("hook") || url.includes("webhook") || url === WEBHOOK;
  });
}

function actividadCalls(spy: ReturnType<typeof vi.fn>) {
  return spy.mock.calls.filter((call) => String(call[0]).includes("/alexa/actividad"));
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

function abierta(options: {
  decir: string;
  turno?: string;
  espera_respuesta: boolean;
}) {
  return {
    ok: true,
    estado: "abierta",
    decir: options.decir,
    turno: options.turno ?? "",
    espera_respuesta: options.espera_respuesta,
  };
}

function estadoOnly(
  estado: "sin_actividad" | "terminada" | "bloqueada" | "perfil_desconocido",
  decir: string,
) {
  return { ok: true, estado, decir };
}

describe("Groki activity interaction model", () => {
  it("adds the five activity intents and keeps GrokiCaptureIntent samples", () => {
    const model = JSON.parse(
      readFileSync(
        join(__dirname, "..", "skill-package-groki/interactionModels/custom/es-ES.json"),
        "utf8",
      ),
    ) as {
      interactionModel: {
        languageModel: {
          intents: Array<{
            name: string;
            slots?: Array<{ name: string; type: string }>;
            samples?: string[];
          }>;
        };
      };
    };
    const intents = model.interactionModel.languageModel.intents;
    const byName = Object.fromEntries(intents.map((intent) => [intent.name, intent]));
    expect(byName.GrokiActividadIntent?.slots ?? []).toEqual([]);
    expect(byName.GrokiActividadIntent?.samples).toEqual([
      "actividad con groki",
      "actividad con groky",
      "actividad con groqui",
      "actividad con grokibot",
      "sigamos la actividad",
      "abre la actividad",
    ]);
    expect(byName.GrokiActividadEstadoIntent?.slots ?? []).toEqual([]);
    expect(byName.GrokiActividadEstadoIntent?.samples).toEqual([
      "cómo va la actividad",
      "a quién le toca en la actividad",
    ]);
    expect(byName.GrokiActividadUnirseIntent?.slots).toEqual([
      { name: "perfil", type: "AMAZON.SearchQuery" },
    ]);
    expect(byName.GrokiActividadUnirseIntent?.samples).toEqual([
      "soy {perfil}",
      "me llamo {perfil}",
      "súmate a la actividad {perfil}",
      "une a {perfil} a la actividad",
    ]);
    expect(byName.GrokiActividadResponderIntent?.slots).toEqual([
      { name: "respuesta", type: "AMAZON.SearchQuery" },
    ]);
    expect(byName.GrokiActividadResponderIntent?.samples).toEqual([
      "respondo {respuesta}",
      "la respuesta es {respuesta}",
      "yo digo {respuesta}",
    ]);
    expect(byName.GrokiActividadResponderIntent?.samples).not.toContain("es {respuesta}");
    expect(byName.GrokiActividadResponderIntent?.samples).not.toContain(
      "creo que es {respuesta}",
    );
    expect(byName.GrokiActividadResponderIntent?.samples).not.toContain(
      "mi respuesta es {respuesta}",
    );
    expect(byName.GrokiActividadSalirIntent?.slots ?? []).toEqual([]);
    expect(byName.GrokiActividadSalirIntent?.samples).toEqual([
      "sal de la actividad",
      "salir de la actividad",
      "deja la actividad",
    ]);
    expect(byName.GrokiCaptureIntent?.slots).toEqual([
      { name: "SearchQuery", type: "RESPUESTA_GROKI" },
    ]);
    expect(byName.GrokiCaptureIntent?.samples).toEqual([
      "{SearchQuery}",
      "es {SearchQuery}",
      "creo que es {SearchQuery}",
      "mi respuesta es {SearchQuery}",
    ]);
  });
});

describe("Groki POST /alexa/actividad", () => {
  it.each([
    ["GrokiActividadIntent", { accion: "abrir" }],
    ["GrokiActividadEstadoIntent", { accion: "estado" }],
    ["GrokiActividadSalirIntent", { accion: "salir" }],
  ] as const)("%s posts the exact contract body", async (intentName, body) => {
    await withFetch(
      async () =>
        new Response(JSON.stringify(estadoOnly("sin_actividad", "No hay actividad.")), {
          status: 200,
        }),
      async (spy) => {
        const { status, json } = await postGroki(grokiEnvelope({ intentName }));
        expect(status).toBe(200);
        expect(speechText(json)).toBe("No hay actividad.");
        expect(json.response.shouldEndSession).toBe(true);
        const call = actividadCalls(spy)[0];
        expect(call).toBeTruthy();
        expect(String(call![0])).toBe(ACTIVIDAD_URL);
        const init = call![1] as RequestInit;
        expect(init.method).toBe("POST");
        expect(init.redirect).toBe("error");
        const headers = init.headers as Record<string, string>;
        expect(headers.Authorization).toBe("Bearer bridge-token");
        expect(headers["CF-Access-Client-Id"]).toBe("cf-id");
        expect(headers["CF-Access-Client-Secret"]).toBe("cf-secret");
        expect(headers["Content-Type"]).toBe("application/json");
        expect(headers.Accept).toBe("application/json");
        expect(JSON.parse(String(init.body))).toEqual(body);
        expect(webhookCalls(spy)).toHaveLength(0);
      },
    );
  });

  it("GrokiActividadUnirseIntent posts accion unirse with perfil", async () => {
    await withFetch(
      async () =>
        new Response(
          JSON.stringify(abierta({ decir: "Te toca.", espera_respuesta: true, turno: "perfil-a" })),
          { status: 200 },
        ),
      async (spy) => {
        const { json } = await postGroki(
          grokiEnvelope({ intentName: "GrokiActividadUnirseIntent", perfil: "perfil-a" }),
        );
        expect(JSON.parse(String((actividadCalls(spy)[0]![1] as RequestInit).body))).toEqual({
          accion: "unirse",
          perfil: "perfil-a",
        });
        expect(speechText(json)).toBe(`Te toca. ${ASK_RESPUESTA}`);
        expect(repromptText(json)).toBe(ASK_RESPUESTA);
        expect(json.response.shouldEndSession).toBe(false);
        expect(json.sessionAttributes).toEqual({ grokiActividadEspera: "respuesta" });
        expect(webhookCalls(spy)).toHaveLength(0);
      },
    );
  });

  it("GrokiActividadResponderIntent posts accion responder only inside an open activity", async () => {
    await withFetch(
      async () =>
        new Response(
          JSON.stringify(abierta({ decir: "Bien.", espera_respuesta: false })),
          { status: 200 },
        ),
      async (spy) => {
        const outside = await postGroki(
          grokiEnvelope({
            intentName: "GrokiActividadResponderIntent",
            respuesta: "lima",
          }),
        );
        expect(speechText(outside.json)).toBe(NEED_OPEN);
        expect(actividadCalls(spy)).toHaveLength(0);

        const inside = await postGroki(
          grokiEnvelope({
            intentName: "GrokiActividadResponderIntent",
            respuesta: "lima",
            attributes: { grokiActividadEspera: "respuesta" },
          }),
        );
        expect(speechText(inside.json)).toBe("Bien.");
        expect(inside.json.response.shouldEndSession).toBe(true);
        expect(JSON.parse(String((actividadCalls(spy)[0]![1] as RequestInit).body))).toEqual({
          accion: "responder",
          texto: "lima",
        });
        expect(webhookCalls(spy)).toHaveLength(0);
      },
    );
  });

  it.each([
    ["sin_actividad", "No hay actividad abierta.", true],
    ["terminada", "La actividad terminó.", true],
    ["bloqueada", "Ahora no se puede.", true],
  ] as const)("%s speaks decir and closes the session", async (estado, decir, endSession) => {
    await withFetch(
      async () => new Response(JSON.stringify(estadoOnly(estado, decir)), { status: 200 }),
      async () => {
        const { json } = await postGroki(
          grokiEnvelope({ intentName: "GrokiActividadIntent" }),
        );
        expect(speechText(json)).toBe(decir);
        expect(json.response.shouldEndSession).toBe(endSession);
        expect(json.sessionAttributes).toBeUndefined();
      },
    );
  });

  it("abierta with espera_respuesta false speaks decir and closes", async () => {
    await withFetch(
      async () =>
        new Response(
          JSON.stringify(abierta({ decir: "Espera tu turno.", espera_respuesta: false })),
          { status: 200 },
        ),
      async () => {
        const { json } = await postGroki(
          grokiEnvelope({ intentName: "GrokiActividadIntent" }),
        );
        expect(speechText(json)).toBe("Espera tu turno.");
        expect(json.response.shouldEndSession).toBe(true);
      },
    );
  });

  it("abierta with espera_respuesta true speaks decir plus the respondo prompt", async () => {
    await withFetch(
      async () =>
        new Response(
          JSON.stringify(
            abierta({ decir: "¿Cuál es la capital?", espera_respuesta: true, turno: "perfil-a" }),
          ),
          { status: 200 },
        ),
      async () => {
        const { json } = await postGroki(
          grokiEnvelope({ intentName: "GrokiActividadIntent" }),
        );
        expect(speechText(json)).toBe(`¿Cuál es la capital? ${ASK_RESPUESTA}`);
        expect(repromptText(json)).toBe(ASK_RESPUESTA);
        expect(json.response.shouldEndSession).toBe(false);
        expect(json.sessionAttributes).toEqual({ grokiActividadEspera: "respuesta" });
      },
    );
  });

  it("perfil_desconocido speaks decir plus the soy prompt and asks again", async () => {
    await withFetch(
      async () =>
        new Response(
          JSON.stringify(estadoOnly("perfil_desconocido", "No encontré ese nombre.")),
          { status: 200 },
        ),
      async () => {
        const { json } = await postGroki(
          grokiEnvelope({ intentName: "GrokiActividadUnirseIntent", perfil: "nadie" }),
        );
        expect(speechText(json)).toBe(`No encontré ese nombre. ${ASK_NOMBRE}`);
        expect(repromptText(json)).toBe(ASK_NOMBRE);
        expect(json.response.shouldEndSession).toBe(false);
        expect(json.sessionAttributes).toEqual({ grokiActividadEspera: "nombre" });
      },
    );
  });

  it("429, 503, and other errors use the contract phrases", async () => {
    await withFetch(
      async () =>
        new Response(JSON.stringify({ ok: false, error: "rate_limited" }), { status: 429 }),
      async (spy) => {
        const { json } = await postGroki(
          grokiEnvelope({ intentName: "GrokiActividadIntent" }),
        );
        expect(speechText(json)).toBe(GROKI_SPEECH.pedidoRateLimited);
        expect(webhookCalls(spy)).toHaveLength(0);
      },
    );
    await withFetch(
      async () =>
        new Response(JSON.stringify({ ok: false, error: "robot_unavailable" }), {
          status: 503,
        }),
      async () => {
        const { json } = await postGroki(
          grokiEnvelope({ intentName: "GrokiActividadEstadoIntent" }),
        );
        expect(speechText(json)).toBe(GROKI_SPEECH.robotUnavailable);
      },
    );
    await withFetch(async () => new Response("nope", { status: 500 }), async () => {
      const { json } = await postGroki(
        grokiEnvelope({ intentName: "GrokiActividadSalirIntent" }),
      );
      expect(speechText(json)).toBe(GROKI_SPEECH.bridgeFailed);
    });
  });

  it("empty or overlong perfil and respuesta do not call the bridge", async () => {
    await withFetch(async () => new Response("{}", { status: 200 }), async (spy) => {
      const emptyPerfil = await postGroki(
        grokiEnvelope({ intentName: "GrokiActividadUnirseIntent", perfil: "   " }),
      );
      expect(speechText(emptyPerfil.json)).toBe(GROKI_SPEECH.repeatPerfil);
      const longPerfil = await postGroki(
        grokiEnvelope({
          intentName: "GrokiActividadUnirseIntent",
          perfil: "p".repeat(31),
        }),
      );
      expect(speechText(longPerfil.json)).toBe(GROKI_SPEECH.repeatPerfil);
      const emptyRespuesta = await postGroki(
        grokiEnvelope({
          intentName: "GrokiActividadResponderIntent",
          respuesta: "",
          attributes: { grokiActividadEspera: "respuesta" },
        }),
      );
      expect(speechText(emptyRespuesta.json)).toBe(GROKI_SPEECH.repeatRespuesta);
      const longRespuesta = await postGroki(
        grokiEnvelope({
          intentName: "GrokiActividadResponderIntent",
          respuesta: "r".repeat(241),
          attributes: { grokiActividadEspera: "respuesta" },
        }),
      );
      expect(speechText(longRespuesta.json)).toBe(GROKI_SPEECH.repeatRespuesta);
      expect(spy).not.toHaveBeenCalled();
    });
  });

  it("inside an activity, GrokiCaptureIntent answers or joins according to what is waited for", async () => {
    await withFetch(
      async () =>
        new Response(
          JSON.stringify(abierta({ decir: "Sigue.", espera_respuesta: true })),
          { status: 200 },
        ),
      async (spy) => {
        await postGroki(
          grokiEnvelope({
            intentName: "GrokiCaptureIntent",
            SearchQuery: "ocho",
            attributes: { grokiActividadEspera: "respuesta" },
          }),
        );
        expect(JSON.parse(String((actividadCalls(spy)[0]![1] as RequestInit).body))).toEqual({
          accion: "responder",
          texto: "ocho",
        });
      },
    );
    await withFetch(
      async () =>
        new Response(
          JSON.stringify(abierta({ decir: "Listo.", espera_respuesta: false })),
          { status: 200 },
        ),
      async (spy) => {
        await postGroki(
          grokiEnvelope({
            intentName: "GrokiCaptureIntent",
            SearchQuery: "perfil-b",
            attributes: { grokiActividadEspera: "nombre" },
          }),
        );
        expect(JSON.parse(String((actividadCalls(spy)[0]![1] as RequestInit).body))).toEqual({
          accion: "unirse",
          perfil: "perfil-b",
        });
      },
    );
  });

  it("outside an activity, GrokiCaptureIntent still runs the current command path", async () => {
    await withFetch(
      async () =>
        new Response(JSON.stringify({ ok: true, accion: "saludar" }), { status: 200 }),
      async (spy) => {
        const { json } = await postGroki(
          grokiEnvelope({
            intentName: "GrokiCaptureIntent",
            SearchQuery: "dile a Groki que salude",
          }),
        );
        expect(speechText(json)).toBe("¡Listo, Groki te saluda!");
        expect(String(spy.mock.calls[0]![0])).toBe("https://bridge.example/alexa/accion");
        expect(actividadCalls(spy)).toHaveLength(0);
      },
    );
  });

  it("FallbackIntent inside an activity reasks without losing wait state", async () => {
    await withFetch(async () => new Response("{}", { status: 200 }), async (spy) => {
      const respuesta = await postGroki(
        grokiEnvelope({
          intentName: "AMAZON.FallbackIntent",
          attributes: { grokiActividadEspera: "respuesta" },
        }),
      );
      expect(speechText(respuesta.json)).toBe(ASK_RESPUESTA);
      expect(repromptText(respuesta.json)).toBe(ASK_RESPUESTA);
      expect(respuesta.json.response.shouldEndSession).toBe(false);
      expect(respuesta.json.sessionAttributes).toEqual({
        grokiActividadEspera: "respuesta",
      });

      const nombre = await postGroki(
        grokiEnvelope({
          intentName: "AMAZON.FallbackIntent",
          attributes: { grokiActividadEspera: "nombre" },
        }),
      );
      expect(speechText(nombre.json)).toBe(ASK_NOMBRE);
      expect(repromptText(nombre.json)).toBe(ASK_NOMBRE);
      expect(nombre.json.sessionAttributes).toEqual({ grokiActividadEspera: "nombre" });
      expect(spy).not.toHaveBeenCalled();
    });
  });

  it("while waiting for a name, GrokiActividadResponderIntent does not post an answer", async () => {
    await withFetch(
      async () =>
        new Response(
          JSON.stringify(estadoOnly("perfil_desconocido", "No encontré ese nombre.")),
          { status: 200 },
        ),
      async (spy) => {
        const unknown = await postGroki(
          grokiEnvelope({ intentName: "GrokiActividadUnirseIntent", perfil: "nadie" }),
        );
        expect(unknown.json.sessionAttributes).toEqual({
          grokiActividadEspera: "nombre",
        });
        const answered = await postGroki(
          grokiEnvelope({
            intentName: "GrokiActividadResponderIntent",
            respuesta: "lima",
            attributes: unknown.json.sessionAttributes,
          }),
        );
        expect(actividadCalls(spy)).toHaveLength(1);
        expect(speechText(answered.json)).toBe(ASK_NOMBRE);
        expect(repromptText(answered.json)).toBe(ASK_NOMBRE);
        expect(answered.json.sessionAttributes).toEqual({
          grokiActividadEspera: "nombre",
        });
      },
    );
  });

  it("during a current game, activity intents keep the game and do not call the activity bridge", async () => {
    await withFetch(
      async () =>
        new Response(JSON.stringify({ ok: true, juego: "trivia", resultado: "acierto" }), {
          status: 200,
        }),
      async (spy) => {
        const start = await postGroki(
          grokiEnvelope({ intentName: "GrokiTriviaIntent" }),
        );
        const joined = await postGroki(
          grokiEnvelope({
            intentName: "GrokiActividadUnirseIntent",
            perfil: "perfil-a",
            attributes: start.json.sessionAttributes,
          }),
        );
        expect(actividadCalls(spy)).toHaveLength(0);
        expect(joined.json.sessionAttributes?.juego).toBe("trivia");

        const opened = await postGroki(
          grokiEnvelope({
            intentName: "GrokiActividadIntent",
            attributes: start.json.sessionAttributes,
          }),
        );
        expect(actividadCalls(spy)).toHaveLength(0);
        expect(opened.json.sessionAttributes?.juego).toBe("trivia");
      },
    );
  });

  it("during a current game, GrokiActividadResponderIntent is treated as a game answer", async () => {
    await withFetch(
      async () =>
        new Response(JSON.stringify({ ok: true, juego: "trivia", resultado: "acierto" }), {
          status: 200,
        }),
      async (spy) => {
        const start = await postGroki(
          grokiEnvelope({ intentName: "GrokiTriviaIntent" }),
        );
        const turn = await postGroki(
          grokiEnvelope({
            intentName: "GrokiActividadResponderIntent",
            respuesta: "gato",
            attributes: start.json.sessionAttributes,
          }),
        );
        expect(turn.status).toBe(200);
        expect(actividadCalls(spy)).toHaveLength(0);
        expect(turn.json.sessionAttributes?.juego).toBe("trivia");
        expect(speechText(turn.json)).toMatch(/capital de Perú/);
        expect(webhookCalls(spy)).toHaveLength(0);
      },
    );
  });

  it("during a current game, an empty GrokiActividadResponderIntent keeps the question", async () => {
    await withFetch(
      async () =>
        new Response(JSON.stringify({ ok: true, juego: "trivia", resultado: "fallo" }), {
          status: 200,
        }),
      async (spy) => {
        const start = await postGroki(
          grokiEnvelope({ intentName: "GrokiTriviaIntent" }),
        );
        const empty = await postGroki(
          grokiEnvelope({
            intentName: "GrokiActividadResponderIntent",
            respuesta: "",
            attributes: start.json.sessionAttributes,
          }),
        );
        expect(empty.json.sessionAttributes).toEqual(start.json.sessionAttributes);
        expect(speechText(empty.json)).toMatch(/trivia/i);
        expect(
          spy.mock.calls.filter((call) => String(call[0]).includes("/alexa/juego")),
        ).toHaveLength(0);
        expect(actividadCalls(spy)).toHaveLength(0);
      },
    );
  });

  it("an open-session side prompt keeps the activity wait so the next answer still posts", async () => {
    await withFetch(
      async () =>
        new Response(
          JSON.stringify(
            abierta({ decir: "Pregunta uno.", espera_respuesta: true, turno: "perfil-a" }),
          ),
          { status: 200 },
        ),
      async (spy) => {
        const opened = await postGroki(
          grokiEnvelope({ intentName: "GrokiActividadIntent" }),
        );
        expect(opened.json.sessionAttributes).toEqual({
          grokiActividadEspera: "respuesta",
        });

        const face = await postGroki(
          grokiEnvelope({
            intentName: "GrokiCaraIntent",
            cara: "de pirata",
            attributes: opened.json.sessionAttributes,
          }),
        );
        expect(face.json.sessionAttributes).toEqual({
          grokiActividadEspera: "respuesta",
        });

        const aviso = await postGroki(
          grokiEnvelope({
            intentName: "GrokiAvisoIntent",
            attributes: opened.json.sessionAttributes,
          }),
        );
        expect(aviso.json.sessionAttributes).toEqual({
          grokiActividadEspera: "respuesta",
        });

        const answered = await postGroki(
          grokiEnvelope({
            intentName: "GrokiActividadResponderIntent",
            respuesta: "lima",
            attributes: face.json.sessionAttributes,
          }),
        );
        expect(speechText(answered.json)).toBe(
          `Pregunta uno. ${ASK_RESPUESTA}`,
        );
        const bodies = actividadCalls(spy).map((call) =>
          JSON.parse(String((call[1] as RequestInit).body)),
        );
        expect(bodies).toContainEqual({ accion: "responder", texto: "lima" });
      },
    );
  });

  it("activity intents do not call webhooks", async () => {
    await withFetch(
      async () =>
        new Response(JSON.stringify(estadoOnly("terminada", "Fin.")), { status: 200 }),
      async (spy) => {
        await postGroki(grokiEnvelope({ intentName: "GrokiActividadIntent" }));
        expect(webhookCalls(spy)).toHaveLength(0);
        expect(actividadCalls(spy)).toHaveLength(1);
      },
    );
  });
});

describe("CAL-1324 characterization", () => {
  const bridge = {
    url: BRIDGE,
    token: "bridge-token",
    cfAccessClientId: "cf-id",
    cfAccessClientSecret: "cf-secret",
  };

  it("actividad POST maps 429, 503, other errors, and invalid payloads", async () => {
    const cases: Array<{ status: number; body: unknown; reason: string }> = [
      { status: 429, body: { ok: false, error: "rate_limited" }, reason: "rate_limited" },
      { status: 503, body: { ok: false, error: "robot_unavailable" }, reason: "unavailable" },
      { status: 503, body: { ok: false, error: "busy" }, reason: "failed" },
      { status: 500, body: { ok: false }, reason: "failed" },
      { status: 200, body: { ok: true, estado: "abierta" }, reason: "failed" },
    ];
    for (const item of cases) {
      const result = await postGrokiActividad(
        bridge,
        { accion: "abrir" },
        6000,
        async () => new Response(JSON.stringify(item.body), { status: item.status }),
      );
      expect(result).toEqual({ ok: false, reason: item.reason });
    }
  });
});

describe("CAL-1327 activity pause", () => {
  it("Resume during an activity wait repeats the wait question", async () => {
    const { json } = await postGroki(
      grokiEnvelope({
        intentName: "AMAZON.ResumeIntent",
        attributes: { grokiActividadEspera: "respuesta" },
      }),
    );
    expect(speechText(json)).toBe(ASK_RESPUESTA);
    expect(json.response.shouldEndSession).toBe(false);
    expect(json.sessionAttributes).toEqual({ grokiActividadEspera: "respuesta" });
  });

  const DEVICE = "amzn1.ask.device.test-device";
  const PAUSA_URL = "https://bridge.example/alexa/pausa";

  function pausaStore() {
    const saved = new Map<string, unknown>();
    return {
      savedFor(aparato: string) {
        return saved.get(aparato) ?? null;
      },
      get saved() {
        return saved.get(DEVICE) ?? null;
      },
      handle(
        input: RequestInfo | URL,
        init: RequestInit | undefined,
        actividad: unknown,
      ) {
        if (String(input) === PAUSA_URL) {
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
              JSON.stringify({
                ok: true,
                pausa: saved.get(body.aparato) ?? null,
              }),
              { status: 200 },
            );
          }
          saved.delete(body.aparato);
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }
        return new Response(JSON.stringify(actividad), { status: 200 });
      },
    };
  }

  it("Pause during an activity wait saves the wait and does not post salir", async () => {
    const store = pausaStore();
    await withFetch(
      async (input, init) =>
        store.handle(input, init, abierta({ decir: "Sigue.", espera_respuesta: true })),
      async (spy) => {
        const { json } = await postGroki(
          grokiEnvelope({
            intentName: "AMAZON.PauseIntent",
            attributes: { grokiActividadEspera: "respuesta" },
            deviceId: DEVICE,
          }),
        );
        expect(speechText(json)).toBe("En pausa.");
        expect(json.response.shouldEndSession).toBe(true);
        expect(actividadCalls(spy)).toHaveLength(0);
        expect(store.saved).toEqual({ tipo: "actividad", espera: "respuesta" });
      },
    );
  });

  it("Resume after a closed session restores a nombre wait when estado is abierta", async () => {
    const store = pausaStore();
    await withFetch(
      async (input, init) =>
        store.handle(
          input,
          init,
          abierta({ decir: "Di tu nombre.", espera_respuesta: false }),
        ),
      async () => {
        await postGroki(
          grokiEnvelope({
            intentName: "AMAZON.PauseIntent",
            attributes: { grokiActividadEspera: "nombre" },
            deviceId: DEVICE,
          }),
        );
        const resumed = await postGroki(
          grokiEnvelope({
            intentName: "AMAZON.ResumeIntent",
            deviceId: DEVICE,
          }),
        );
        expect(speechText(resumed.json)).toBe(`Di tu nombre. ${ASK_NOMBRE}`);
        expect(resumed.json.sessionAttributes).toEqual({
          grokiActividadEspera: "nombre",
        });
        expect(store.saved).toBeNull();
      },
    );
  });

  it("a failed estado keeps the saved activity pause", async () => {
    const store = pausaStore();
    await withFetch(
      async (input, init) => {
        if (String(input) === PAUSA_URL) {
          return store.handle(input, init, {});
        }
        return new Response("nope", { status: 500 });
      },
      async () => {
        await postGroki(
          grokiEnvelope({
            intentName: "AMAZON.PauseIntent",
            attributes: { grokiActividadEspera: "respuesta" },
            deviceId: DEVICE,
          }),
        );
        const resumed = await postGroki(
          grokiEnvelope({
            intentName: "AMAZON.ResumeIntent",
            deviceId: DEVICE,
          }),
        );
        expect(speechText(resumed.json)).toBe(GROKI_SPEECH.bridgeFailed);
        expect(store.saved).toEqual({ tipo: "actividad", espera: "respuesta" });
      },
    );
  });

  it("Stop and Cancel on a saved activity pause post salir and delete the pause", async () => {
    for (const intentName of ["AMAZON.StopIntent", "AMAZON.CancelIntent"]) {
      const store = pausaStore();
      await withFetch(
        async (input, init) =>
          store.handle(
            input,
            init,
            estadoOnly("terminada", "Saliste de la actividad."),
          ),
        async (spy) => {
          await postGroki(
            grokiEnvelope({
              intentName: "AMAZON.PauseIntent",
              attributes: { grokiActividadEspera: "respuesta" },
              deviceId: DEVICE,
            }),
          );
          const ended = await postGroki(
            grokiEnvelope({ intentName, deviceId: DEVICE }),
          );
          expect(speechText(ended.json)).toBe("Saliste de la actividad.");
          expect(ended.json.response.shouldEndSession).toBe(true);
          expect(
            actividadCalls(spy).some((call) => {
              const body = JSON.parse(String((call[1] as RequestInit).body)) as {
                accion: string;
              };
              return body.accion === "salir";
            }),
          ).toBe(true);
          expect(store.saved).toBeNull();
        },
      );
    }
  });

  it("a failed salir still closes the session and deletes the saved pause", async () => {
    const store = pausaStore();
    await withFetch(
      async (input, init) => {
        if (String(input) === PAUSA_URL) {
          return store.handle(input, init, {});
        }
        return new Response("nope", { status: 500 });
      },
      async () => {
        await postGroki(
          grokiEnvelope({
            intentName: "AMAZON.PauseIntent",
            attributes: { grokiActividadEspera: "respuesta" },
            deviceId: DEVICE,
          }),
        );
        const ended = await postGroki(
          grokiEnvelope({
            intentName: "AMAZON.StopIntent",
            deviceId: DEVICE,
          }),
        );
        expect(speechText(ended.json)).toBe(GROKI_SPEECH.bridgeFailed);
        expect(ended.json.response.shouldEndSession).toBe(true);
        expect(store.saved).toBeNull();
      },
    );
  });

  it("opening an activity deletes a saved pause for that device", async () => {
    const store = pausaStore();
    await withFetch(
      async (input, init) =>
        store.handle(
          input,
          init,
          abierta({ decir: "Empieza.", espera_respuesta: true }),
        ),
      async () => {
        await postGroki(
          grokiEnvelope({
            intentName: "AMAZON.PauseIntent",
            attributes: { grokiActividadEspera: "respuesta" },
            deviceId: DEVICE,
          }),
        );
        await postGroki(
          grokiEnvelope({
            intentName: "GrokiActividadIntent",
            deviceId: DEVICE,
          }),
        );
        expect(store.saved).toBeNull();
      },
    );
  });

  it("Stop and Cancel of an open activity close the session whatever salir returns", async () => {
    for (const intentName of ["AMAZON.StopIntent", "AMAZON.CancelIntent"]) {
      const store = pausaStore();
      await withFetch(
        async (input, init) =>
          store.handle(
            input,
            init,
            abierta({ decir: "Sigue abierta.", espera_respuesta: true }),
          ),
        async (spy) => {
          const ended = await postGroki(
            grokiEnvelope({
              intentName,
              attributes: { grokiActividadEspera: "respuesta" },
              deviceId: DEVICE,
            }),
          );
          expect(ended.json.response.shouldEndSession).toBe(true);
          expect(speechText(ended.json)).toBe("Sigue abierta.");
          expect(speechText(ended.json)).not.toContain(ASK_RESPUESTA);
          expect(ended.json.response.reprompt).toBeUndefined();
          expect(ended.json.sessionAttributes?.grokiActividadEspera).toBeUndefined();
          expect(
            actividadCalls(spy).some((call) => {
              const body = JSON.parse(String((call[1] as RequestInit).body)) as {
                accion: string;
              };
              return body.accion === "salir";
            }),
          ).toBe(true);
        },
      );
    }
  });

  it("Stop of an open activity speaks salir decir without asking for the name", async () => {
    const store = pausaStore();
    await withFetch(
      async (input, init) =>
        store.handle(
          input,
          init,
          estadoOnly("perfil_desconocido", "No encontré ese nombre."),
        ),
      async () => {
        const ended = await postGroki(
          grokiEnvelope({
            intentName: "AMAZON.StopIntent",
            attributes: { grokiActividadEspera: "nombre" },
            deviceId: DEVICE,
          }),
        );
        expect(ended.json.response.shouldEndSession).toBe(true);
        expect(speechText(ended.json)).toBe("No encontré ese nombre.");
        expect(speechText(ended.json)).not.toContain(ASK_NOMBRE);
        expect(ended.json.response.reprompt).toBeUndefined();
      },
    );
  });

  it("perfil_desconocido keeps the pause until the activity is open", async () => {
    const store = pausaStore();
    await withFetch(
      async (input, init) => {
        if (String(input) === PAUSA_URL) {
          return store.handle(input, init, {});
        }
        const body = JSON.parse(String(init?.body ?? "{}")) as { accion: string };
        if (body.accion === "abrir") {
          return new Response(
            JSON.stringify(
              estadoOnly("perfil_desconocido", "No encontré ese nombre."),
            ),
            { status: 200 },
          );
        }
        return new Response(
          JSON.stringify(abierta({ decir: "Empieza.", espera_respuesta: true })),
          { status: 200 },
        );
      },
      async () => {
        await postGroki(
          grokiEnvelope({
            intentName: "AMAZON.PauseIntent",
            attributes: { grokiActividadEspera: "respuesta" },
            deviceId: DEVICE,
          }),
        );
        const asked = await postGroki(
          grokiEnvelope({
            intentName: "GrokiActividadIntent",
            deviceId: DEVICE,
          }),
        );
        expect(asked.json.sessionAttributes).toEqual({
          grokiActividadEspera: "nombre",
        });
        expect(store.saved).toEqual({ tipo: "actividad", espera: "respuesta" });
        await postGroki(
          grokiEnvelope({
            intentName: "GrokiActividadUnirseIntent",
            perfil: "Ana",
            attributes: { grokiActividadEspera: "nombre" },
            deviceId: DEVICE,
          }),
        );
        expect(store.saved).toBeNull();
      },
    );
  });
});

describe("CAL-1327 pause reader", () => {
  const bridge = {
    url: BRIDGE,
    token: "bridge-token",
    cfAccessClientId: "cf-id",
    cfAccessClientSecret: "cf-secret",
  };

  it("rejects extra fields and invalid types on a saved pause", async () => {
    const cases = [
      {
        ok: true,
        pausa: {
          tipo: "juego",
          juego: "trivia",
          turno: 0,
          puntaje: 0,
          pista: "0",
          extra: true,
        },
      },
      {
        ok: true,
        pausa: {
          tipo: "juego",
          juego: "trivia",
          turno: "0",
          puntaje: 0,
          pista: "0",
        },
      },
      {
        ok: true,
        pausa: { tipo: "actividad", espera: "respuesta", extra: 1 },
      },
    ];
    for (const body of cases) {
      const result = await postGrokiPausa(
        bridge,
        { accion: "leer", aparato: "amzn1.ask.device.test-device" },
        6000,
        async () => new Response(JSON.stringify(body), { status: 200 }),
      );
      expect(result).toEqual({ ok: false, reason: "failed" });
    }
  });

  it("caps a pause POST under 1.5 seconds even when asked for 7000", async () => {
    const started = Date.now();
    const result = await postGrokiPausa(
      bridge,
      { accion: "leer", aparato: "amzn1.ask.device.test-device" },
      7000,
      async (_input, init) =>
        new Promise((_, reject) => {
          init?.signal?.addEventListener("abort", () => {
            reject(Object.assign(new Error("aborted"), { name: "AbortError" }));
          });
        }),
    );
    expect(result).toEqual({ ok: false, reason: "failed" });
    expect(Date.now() - started).toBeLessThan(2500);
    expect(Date.now() - started).toBeGreaterThan(1000);
  });
});
