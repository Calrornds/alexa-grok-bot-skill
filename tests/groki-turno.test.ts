import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadConfig } from "../src/config.js";
import { handleHttpRequest } from "../src/http-app.js";

const __dirname = dirname(fileURLToPath(import.meta.url));

const BOTS_SKILL_ID = "amzn1.ask.skill.test-app-id";
const GROKI_SKILL_ID = "amzn1.ask.skill.groki-skill-id";
const BRIDGE = "https://bridge.example/alexa/canciones";
const WEBHOOK = "https://example.com/chief-hook";
const TURNO_URL = "https://bridge.example/alexa/turno";
const PEDIDO_URL = "https://bridge.example/alexa/pedido";
const DEVICE = "amzn1.ask.device.TESTDEVICE";
const SESION_ATTR = "grokiConversacionSesion";
const ASK = "¿Qué hago?";
const WAIT = "El puente no me respondió. Di sigue para ver si ya está.";
const PAUSE_FAILED =
  "No pude guardar la pausa. Seguimos aquí. Di «para» si quieres terminar.";
const NO_DEVICE = "No pude abrir la conversación.";
const CONFIRM_REPROMPT = "¿Sí o no?";
const CUENTO_URL = "https://bridge.example/alexa/cuento";
const PAUSA_URL = "https://bridge.example/alexa/pausa";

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
  type?: string;
  intentName?: string;
  query?: string;
  SearchQuery?: string;
  pedido?: string;
  aviso?: string;
  perfil?: string;
  respuesta?: string;
  attributes?: Record<string, unknown>;
  deviceId?: string | null;
}) {
  const slots: Record<string, { name: string; value?: string }> = {};
  if (options.query !== undefined) {
    slots.query = { name: "query", value: options.query };
  }
  if (options.SearchQuery !== undefined) {
    slots.SearchQuery = { name: "SearchQuery", value: options.SearchQuery };
  }
  if (options.pedido !== undefined) {
    slots.pedido = { name: "pedido", value: options.pedido };
  }
  if (options.aviso !== undefined) {
    slots.aviso = { name: "aviso", value: options.aviso };
  }
  if (options.perfil !== undefined) {
    slots.perfil = { name: "perfil", value: options.perfil };
  }
  if (options.respuesta !== undefined) {
    slots.respuesta = { name: "respuesta", value: options.respuesta };
  }
  const deviceId =
    options.deviceId === null ? undefined : (options.deviceId ?? DEVICE);
  return {
    version: "1.0",
    session: {
      application: { applicationId: GROKI_SKILL_ID },
      attributes: options.attributes,
    },
    context: {
      System: {
        application: { applicationId: GROKI_SKILL_ID },
        device: deviceId ? { deviceId } : undefined,
      },
    },
    request: {
      type: options.type ?? "IntentRequest",
      requestId: "amzn1.echo-api.request.turno",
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

function turnoOk(
  decir: string,
  seguir = true,
  confirmar = false,
): Record<string, unknown> {
  return { ok: true, decir, seguir, confirmar };
}

function callsTo(spy: ReturnType<typeof vi.fn>, path: string): unknown[][] {
  return spy.mock.calls.filter((call) => String(call[0]).includes(path));
}

function turnoBodies(spy: ReturnType<typeof vi.fn>): Array<{
  sesion: string;
  aparato: string;
  texto: string;
}> {
  return callsTo(spy, "/alexa/turno").map((call) => {
    return JSON.parse(String((call[1] as RequestInit).body)) as {
      sesion: string;
      aparato: string;
      texto: string;
    };
  });
}

async function openConversation(): Promise<{
  sesion: string;
  attributes: Record<string, unknown>;
}> {
  const opened = await postGroki(
    grokiEnvelope({ intentName: "GrokiConversarIntent" }),
  );
  const sesion = opened.json.sessionAttributes?.[SESION_ATTR];
  expect(opened.status).toBe(200);
  expect(speechText(opened.json)).toBe(ASK);
  expect(opened.json.response.shouldEndSession).toBe(false);
  expect(typeof sesion).toBe("string");
  return {
    sesion: String(sesion),
    attributes: opened.json.sessionAttributes ?? {},
  };
}

describe("Groki multi-turn conversation", () => {
  it("opens on GrokiConversarIntent, asks Qué hago, and does not call the bridge", async () => {
    await withFetch(
      async () => new Response("{}", { status: 500 }),
      async (spy) => {
        const { json } = await postGroki(
          grokiEnvelope({ intentName: "GrokiConversarIntent" }),
        );
        expect(speechText(json)).toBe(ASK);
        expect(json.response.shouldEndSession).toBe(false);
        expect(json.response.reprompt?.outputSpeech?.text).toBe(ASK);
        expect(typeof json.sessionAttributes?.[SESION_ATTR]).toBe("string");
        expect(String(json.sessionAttributes?.[SESION_ATTR])).toMatch(
          /^[A-Za-z0-9_-]{1,64}$/,
        );
        expect(spy).toHaveBeenCalledTimes(0);
      },
    );
  });

  it("opens on hablemos the same way", async () => {
    const { json } = await postGroki(
      grokiEnvelope({ intentName: "GrokiConversarIntent" }),
    );
    expect(speechText(json)).toBe(ASK);
    expect(json.response.shouldEndSession).toBe(false);
  });

  it("refuses to open without deviceId, speaks an error, and closes", async () => {
    await withFetch(
      async () => new Response("{}", { status: 500 }),
      async (spy) => {
        const { json } = await postGroki(
          grokiEnvelope({
            intentName: "GrokiConversarIntent",
            deviceId: null,
          }),
        );
        expect(speechText(json)).toBeTruthy();
        expect(speechText(json)).not.toBe(ASK);
        expect(json.response.shouldEndSession).toBe(true);
        expect(json.sessionAttributes?.[SESION_ATTR]).toBeUndefined();
        expect(spy).toHaveBeenCalledTimes(0);
      },
    );
  });

  it("sends the same sesion and aparato on later turns and speaks decir", async () => {
    await withFetch(
      async () =>
        new Response(JSON.stringify(turnoOk("La tele está apagada.")), {
          status: 200,
        }),
      async (spy) => {
        const opened = await openConversation();
        const first = await postGroki(
          grokiEnvelope({
            intentName: "GrokiCaptureIntent",
            SearchQuery: "prende la tele",
            attributes: opened.attributes,
          }),
        );
        const second = await postGroki(
          grokiEnvelope({
            intentName: "GrokiPedidoIntent",
            pedido: "qué hay hoy",
            attributes: first.json.sessionAttributes,
          }),
        );
        expect(speechText(first.json)).toBe("La tele está apagada.");
        expect(first.json.response.shouldEndSession).toBe(false);
        expect(speechText(second.json)).toBe("La tele está apagada.");
        expect(turnoBodies(spy)).toEqual([
          {
            sesion: opened.sesion,
            aparato: DEVICE,
            texto: "prende la tele",
          },
          {
            sesion: opened.sesion,
            aparato: DEVICE,
            texto: "qué hay hoy",
          },
        ]);
        expect(callsTo(spy, "/alexa/pedido")).toHaveLength(0);
        expect(callsTo(spy, "/alexa/accion")).toHaveLength(0);
        expect(String(callsTo(spy, "/alexa/turno")[0]![0])).toBe(TURNO_URL);
      },
    );
  });

  it.each([
    ["GrokiCaptureIntent", { SearchQuery: "qué hay hoy" }, "qué hay hoy"],
    ["GrokiPedidoIntent", { pedido: "prende la tele" }, "prende la tele"],
    [
      "GrokiActividadResponderIntent",
      { respuesta: "ocho" },
      "ocho",
    ],
    ["GrokiActividadUnirseIntent", { perfil: "ana" }, "soy ana"],
    ["AMAZON.YesIntent", {}, "sí"],
    ["AMAZON.NoIntent", {}, "no"],
    ["AMAZON.ResumeIntent", {}, "sigue"],
    ["GrokiSaludarIntent", {}, "saluda"],
    ["GrokiBailarIntent", {}, "baila"],
    ["GrokiSentarseIntent", {}, "sientate"],
    ["GrokiFotoIntent", {}, "enciende la cámara"],
    ["GrokiDormirIntent", {}, "vete a dormir"],
    ["GrokiDespertarIntent", {}, "despierta al robot"],
    ["GrokiMisionIntent", {}, "enciende el laser"],
    ["GrokiCaraIntent", {}, "pon cara"],
    ["GrokiAvisoIntent", { aviso: "hola" }, "dile a groki que diga"],
  ] as const)(
    "open conversation maps %s to the contract text",
    async (intentName, slots, texto) => {
      await withFetch(
        async () =>
          new Response(JSON.stringify(turnoOk("Listo.")), { status: 200 }),
        async (spy) => {
          const opened = await openConversation();
          const turn = await postGroki(
            grokiEnvelope({
              intentName,
              ...slots,
              attributes: opened.attributes,
            }),
          );
          expect(speechText(turn.json)).toBe("Listo.");
          expect(turnoBodies(spy)).toEqual([
            { sesion: opened.sesion, aparato: DEVICE, texto },
          ]);
          expect(callsTo(spy, "/alexa/pedido")).toHaveLength(0);
          expect(callsTo(spy, "/alexa/accion")).toHaveLength(0);
        },
      );
    },
  );

  it.each([
    "AMAZON.StopIntent",
    "AMAZON.CancelIntent",
    "AMAZON.PauseIntent",
  ] as const)(
    "open conversation %s closes without touching pause or a game",
    async (intentName) => {
      await withFetch(
        async (input) => {
          if (String(input).includes("/alexa/pausa")) {
            return new Response(
              JSON.stringify({
                ok: true,
                pausa: {
                  tipo: "juego",
                  juego: "trivia",
                  turno: 1,
                  puntaje: 0,
                  pista: "0",
                },
              }),
              { status: 200 },
            );
          }
          return new Response("{}", { status: 500 });
        },
        async (spy) => {
          const opened = await openConversation();
          const closed = await postGroki(
            grokiEnvelope({
              intentName,
              attributes: {
                ...opened.attributes,
                juego: "trivia",
                turno: 0,
                puntaje: 0,
                pista: "0",
              },
            }),
          );
          expect(closed.json.response.shouldEndSession).toBe(true);
          expect(closed.json.sessionAttributes?.[SESION_ATTR]).toBeUndefined();
          expect(callsTo(spy, "/alexa/pausa")).toHaveLength(0);
          expect(callsTo(spy, "/alexa/juego")).toHaveLength(0);
          expect(callsTo(spy, "/alexa/turno")).toHaveLength(0);
        },
      );
    },
  );

  it("open conversation Resume posts sigue and does not resume audio", async () => {
    await withFetch(
      async (input) => {
        if (String(input).includes("/alexa/turno")) {
          return new Response(
            JSON.stringify(turnoOk("No tengo nada pendiente. ¿Qué hago?")),
            { status: 200 },
          );
        }
        return new Response("{}", { status: 500 });
      },
      async (spy) => {
        const opened = await openConversation();
        const resumed = await postGroki(
          grokiEnvelope({
            intentName: "AMAZON.ResumeIntent",
            attributes: opened.attributes,
          }),
        );
        expect(speechText(resumed.json)).toBe(
          "No tengo nada pendiente. ¿Qué hago?",
        );
        expect(turnoBodies(spy)[0]?.texto).toBe("sigue");
        expect(
          spy.mock.calls.some((call) => String(call[0]).includes("/medios/")),
        ).toBe(false);
      },
    );
  });

  it("SessionEndedRequest closes the conversation without calling the bridge", async () => {
    await withFetch(
      async () => new Response("{}", { status: 500 }),
      async (spy) => {
        const opened = await openConversation();
        const ended = await postGroki(
          grokiEnvelope({
            type: "SessionEndedRequest",
            attributes: opened.attributes,
          }),
        );
        expect(ended.json.response.shouldEndSession).toBe(true);
        expect(spy).toHaveBeenCalledTimes(0);
      },
    );
  });

  it("activity join and answer go to the bridge and do not open activity", async () => {
    await withFetch(
      async (input) => {
        if (String(input).includes("/alexa/turno")) {
          return new Response(JSON.stringify(turnoOk("Sigo aquí.")), {
            status: 200,
          });
        }
        return new Response("{}", { status: 500 });
      },
      async (spy) => {
        const opened = await openConversation();
        const joined = await postGroki(
          grokiEnvelope({
            intentName: "GrokiActividadUnirseIntent",
            perfil: "ana",
            attributes: opened.attributes,
          }),
        );
        const answered = await postGroki(
          grokiEnvelope({
            intentName: "GrokiActividadResponderIntent",
            respuesta: "ocho",
            attributes: joined.json.sessionAttributes,
          }),
        );
        expect(speechText(joined.json)).toBe("Sigo aquí.");
        expect(speechText(answered.json)).toBe("Sigo aquí.");
        expect(joined.json.sessionAttributes?.[SESION_ATTR]).toBe(opened.sesion);
        expect(callsTo(spy, "/alexa/actividad")).toHaveLength(0);
        expect(turnoBodies(spy).map((body) => body.texto)).toEqual([
          "soy ana",
          "ocho",
        ]);
      },
    );
  });

  it.each([
    "GrokiCuentoIntent",
    "GrokiSimonIntent",
    "GrokiTriviaIntent",
    "GrokiTesoroIntent",
    "GrokiJukeboxIntent",
    "GrokiActividadIntent",
  ] as const)("open conversation exits on %s", async (intentName) => {
    await withFetch(
      async (input) => {
        const url = String(input);
        if (url.includes("/alexa/cuento")) {
          return new Response(
            JSON.stringify({
              ok: true,
              sesion: "cuento-1",
              estado: "en_curso",
              texto: "Había una vez.",
              escuchar: true,
              fin: false,
              parte: 1,
            }),
            { status: 200 },
          );
        }
        if (url.includes("/alexa/canciones") || url.includes("canciones")) {
          return new Response(
            JSON.stringify({
              url: "https://bridge.example/medios/ticket-1",
              token: "",
            }),
            { status: 200 },
          );
        }
        if (url.includes("/alexa/actividad")) {
          return new Response(
            JSON.stringify({
              ok: true,
              estado: "abierta",
              decir: "Actividad abierta.",
              turno: "ana",
              espera_respuesta: true,
            }),
            { status: 200 },
          );
        }
        if (url.includes("/alexa/juego")) {
          return new Response(
            JSON.stringify({
              ok: true,
              juego: "simon",
              orden: "saltar",
              equivoco: false,
            }),
            { status: 200 },
          );
        }
        if (url.includes("/alexa/pausa")) {
          return new Response(JSON.stringify({ ok: true, pausa: null }), {
            status: 200,
          });
        }
        return new Response("{}", { status: 500 });
      },
      async (spy) => {
        const opened = await openConversation();
        const left = await postGroki(
          grokiEnvelope({
            intentName,
            query: intentName === "GrokiCuentoIntent" ? "nemo" : "musica",
            attributes: opened.attributes,
          }),
        );
        expect(left.json.sessionAttributes?.[SESION_ATTR]).toBeUndefined();
        expect(callsTo(spy, "/alexa/turno")).toHaveLength(0);
      },
    );
  });

  it.each([
    "AMAZON.FallbackIntent",
    "AMAZON.HelpIntent",
    "AMAZON.NavigateHomeIntent",
    "GrokiActividadEstadoIntent",
  ] as const)(
    "open conversation %s reasks without calling the bridge",
    async (intentName) => {
      await withFetch(
        async () => new Response("{}", { status: 500 }),
        async (spy) => {
          const opened = await openConversation();
          const turn = await postGroki(
            grokiEnvelope({
              intentName,
              attributes: opened.attributes,
            }),
          );
          expect(speechText(turn.json)).toBe(ASK);
          expect(turn.json.response.shouldEndSession).toBe(false);
          expect(turn.json.sessionAttributes?.[SESION_ATTR]).toBe(opened.sesion);
          expect(spy).toHaveBeenCalledTimes(0);
        },
      );
    },
  );

  it("empty SearchQuery reasks and keeps the session", async () => {
    await withFetch(
      async () => new Response("{}", { status: 500 }),
      async (spy) => {
        const opened = await openConversation();
        const turn = await postGroki(
          grokiEnvelope({
            intentName: "GrokiCaptureIntent",
            SearchQuery: "   ",
            attributes: opened.attributes,
          }),
        );
        expect(speechText(turn.json)).toBe(ASK);
        expect(turn.json.sessionAttributes?.[SESION_ATTR]).toBe(opened.sesion);
        expect(spy).toHaveBeenCalledTimes(0);
      },
    );
  });

  it("does not treat AMAZON.SearchQuery as an intent", async () => {
    await withFetch(
      async () => new Response("{}", { status: 500 }),
      async (spy) => {
        const opened = await openConversation();
        const turn = await postGroki(
          grokiEnvelope({
            intentName: "AMAZON.SearchQuery",
            SearchQuery: "prende la tele",
            attributes: opened.attributes,
          }),
        );
        expect(speechText(turn.json)).toBe(ASK);
        expect(spy).toHaveBeenCalledTimes(0);
      },
    );
  });

  it("text longer than 240 characters is not sent and the session stays open", async () => {
    await withFetch(
      async () => new Response("{}", { status: 500 }),
      async (spy) => {
        const opened = await openConversation();
        const turn = await postGroki(
          grokiEnvelope({
            intentName: "GrokiCaptureIntent",
            SearchQuery: "a".repeat(241),
            attributes: opened.attributes,
          }),
        );
        expect(speechText(turn.json)).toMatch(/corto/i);
        expect(turn.json.response.shouldEndSession).toBe(false);
        expect(turn.json.sessionAttributes?.[SESION_ATTR]).toBe(opened.sesion);
        expect(spy).toHaveBeenCalledTimes(0);
      },
    );
  });

  it("seguir false speaks decir and closes", async () => {
    await withFetch(
      async () =>
        new Response(JSON.stringify(turnoOk("Hasta luego.", false)), {
          status: 200,
        }),
      async () => {
        const opened = await openConversation();
        const turn = await postGroki(
          grokiEnvelope({
            intentName: "GrokiCaptureIntent",
            SearchQuery: "gracias",
            attributes: opened.attributes,
          }),
        );
        expect(speechText(turn.json)).toBe("Hasta luego.");
        expect(turn.json.response.shouldEndSession).toBe(true);
      },
    );
  });

  it("confirmar true keeps the session and the next turn is posted the same way", async () => {
    await withFetch(
      async (_input, init) => {
        const body = JSON.parse(String(init?.body ?? "{}")) as { texto?: string };
        if (body.texto === "sí") {
          return new Response(JSON.stringify(turnoOk("Enviado.")), {
            status: 200,
          });
        }
        return new Response(
          JSON.stringify(turnoOk("¿Lo envío?", true, true)),
          { status: 200 },
        );
      },
      async (spy) => {
        const opened = await openConversation();
        const asked = await postGroki(
          grokiEnvelope({
            intentName: "GrokiCaptureIntent",
            SearchQuery: "dile a un bot que revise",
            attributes: opened.attributes,
          }),
        );
        expect(speechText(asked.json)).toBe("¿Lo envío?");
        expect(asked.json.response.shouldEndSession).toBe(false);
        expect(asked.json.response.reprompt?.outputSpeech?.text).toBe(
          CONFIRM_REPROMPT,
        );
        const confirmed = await postGroki(
          grokiEnvelope({
            intentName: "AMAZON.YesIntent",
            attributes: asked.json.sessionAttributes,
          }),
        );
        expect(speechText(confirmed.json)).toBe("Enviado.");
        expect(turnoBodies(spy).map((body) => body.texto)).toEqual([
          "dile a un bot que revise",
          "sí",
        ]);
      },
    );
  });

  it("bridge timeout or bad payload speaks the wait phrase and keeps the session", async () => {
    await withFetch(
      async () => new Response("nope", { status: 500 }),
      async () => {
        const opened = await openConversation();
        const failed = await postGroki(
          grokiEnvelope({
            intentName: "GrokiCaptureIntent",
            SearchQuery: "prende la tele",
            attributes: opened.attributes,
          }),
        );
        expect(speechText(failed.json)).toBe(WAIT);
        expect(failed.json.response.shouldEndSession).toBe(false);
        expect(failed.json.sessionAttributes?.[SESION_ATTR]).toBe(opened.sesion);
      },
    );

    await withFetch(
      async () =>
        new Response(JSON.stringify({ ok: true, decir: "hola" }), {
          status: 200,
        }),
      async () => {
        const opened = await openConversation();
        const bad = await postGroki(
          grokiEnvelope({
            intentName: "GrokiCaptureIntent",
            SearchQuery: "prende la tele",
            attributes: opened.attributes,
          }),
        );
        expect(speechText(bad.json)).toBe(WAIT);
        expect(bad.json.response.shouldEndSession).toBe(false);
      },
    );
  });

  it("after a timeout, Resume posts sigue and does not replay the previous order", async () => {
    await withFetch(
      async (_input, init) => {
        const body = JSON.parse(String(init?.body ?? "{}")) as { texto?: string };
        if (body.texto === "sigue") {
          return new Response(
            JSON.stringify(turnoOk("No tengo nada pendiente. ¿Qué hago?")),
            { status: 200 },
          );
        }
        return new Response("timeout", { status: 504 });
      },
      async (spy) => {
        const opened = await openConversation();
        const failed = await postGroki(
          grokiEnvelope({
            intentName: "GrokiCaptureIntent",
            SearchQuery: "prende la tele",
            attributes: opened.attributes,
          }),
        );
        expect(speechText(failed.json)).toBe(WAIT);
        const resumed = await postGroki(
          grokiEnvelope({
            intentName: "AMAZON.ResumeIntent",
            attributes: failed.json.sessionAttributes,
          }),
        );
        expect(speechText(resumed.json)).toBe(
          "No tengo nada pendiente. ¿Qué hago?",
        );
        expect(turnoBodies(spy).map((body) => body.texto)).toEqual([
          "prende la tele",
          "sigue",
        ]);
      },
    );
  });

  it("waits at most 6 seconds for the bridge", async () => {
    vi.useFakeTimers();
    const spy = vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          const err = new Error("aborted");
          err.name = "AbortError";
          reject(err);
        });
      });
    });
    const original = globalThis.fetch;
    globalThis.fetch = spy as unknown as typeof fetch;
    try {
      const opened = await postGroki(
        grokiEnvelope({ intentName: "GrokiConversarIntent" }),
      );
      const pending = postGroki(
        grokiEnvelope({
          intentName: "GrokiCaptureIntent",
          SearchQuery: "prende la tele",
          attributes: opened.json.sessionAttributes,
        }),
        testConfig({ COS_WEBHOOK_TIMEOUT_MS: "8000" }),
      );
      await vi.advanceTimersByTimeAsync(5999);
      expect(spy).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1);
      const res = await pending;
      expect(speechText(res.json)).toBe(WAIT);
      expect(res.json.response.shouldEndSession).toBe(false);
    } finally {
      globalThis.fetch = original;
      vi.useRealTimers();
    }
  });

  it("outside conversation, yes and no continue a story", async () => {
    await withFetch(
      async (_input, init) => {
        const body = JSON.parse(String(init?.body ?? "{}")) as {
          respuesta?: string;
        };
        return new Response(
          JSON.stringify({
            ok: true,
            sesion: "cuento-1",
            estado: "en_curso",
            texto: `oido ${body.respuesta ?? ""}`,
            escuchar: true,
            fin: false,
            parte: 1,
          }),
          { status: 200 },
        );
      },
      async (spy) => {
        const yes = await postGroki(
          grokiEnvelope({
            intentName: "AMAZON.YesIntent",
            attributes: {
              grokiCuentoSesion: "cuento-1",
              grokiCuentoPregunta: "¿Sigo?",
            },
          }),
        );
        const no = await postGroki(
          grokiEnvelope({
            intentName: "AMAZON.NoIntent",
            attributes: {
              grokiCuentoSesion: "cuento-1",
              grokiCuentoPregunta: "¿Sigo?",
            },
          }),
        );
        expect(speechText(yes.json)).toBe("oido sí");
        expect(speechText(no.json)).toBe("oido no");
        const bodies = callsTo(spy, "/alexa/cuento").map((call) =>
          JSON.parse(String((call[1] as RequestInit).body)),
        );
        expect(bodies[0]).toMatchObject({ accion: "seguir", respuesta: "sí" });
        expect(bodies[1]).toMatchObject({ accion: "seguir", respuesta: "no" });
        expect(callsTo(spy, "/alexa/turno")).toHaveLength(0);
      },
    );
  });

  it("outside conversation, yes and no play as game answers", async () => {
    const random = vi.spyOn(Math, "random").mockReturnValue(0);
    try {
      await withFetch(
        async (_input, init) => {
          const body = JSON.parse(String(init?.body ?? "{}")) as {
            orden?: string;
          };
          return new Response(
            JSON.stringify({
              ok: true,
              juego: "simon",
              orden: body.orden,
              equivoco: false,
            }),
            { status: 200 },
          );
        },
        async (spy) => {
          const start = await postGroki(
            grokiEnvelope({ intentName: "GrokiSimonIntent" }),
          );
          expect(start.json.sessionAttributes?.juego).toBe("simon");
          const no = await postGroki(
            grokiEnvelope({
              intentName: "AMAZON.NoIntent",
              attributes: start.json.sessionAttributes,
            }),
          );
          expect(speechText(no.json)).toMatch(/Di sí para seguir/);
          expect(no.json.sessionAttributes?.turno).toBe(1);
          const yes = await postGroki(
            grokiEnvelope({
              intentName: "AMAZON.YesIntent",
              attributes: start.json.sessionAttributes,
            }),
          );
          expect(speechText(yes.json)).not.toMatch(/Di sí para seguir/);
          expect(yes.json.sessionAttributes?.turno).toBe(2);
          expect(callsTo(spy, "/alexa/turno")).toHaveLength(0);
        },
      );
    } finally {
      random.mockRestore();
    }
  });

  it("outside conversation, yes and no answer an open activity", async () => {
    await withFetch(
      async (_input, init) => {
        const body = JSON.parse(String(init?.body ?? "{}")) as {
          accion?: string;
          texto?: string;
        };
        return new Response(
          JSON.stringify({
            ok: true,
            estado: "abierta",
            decir: `actividad ${body.texto ?? body.accion}`,
            turno: "ana",
            espera_respuesta: true,
          }),
          { status: 200 },
        );
      },
      async (spy) => {
        const yes = await postGroki(
          grokiEnvelope({
            intentName: "AMAZON.YesIntent",
            attributes: { grokiActividadEspera: "respuesta" },
          }),
        );
        const no = await postGroki(
          grokiEnvelope({
            intentName: "AMAZON.NoIntent",
            attributes: { grokiActividadEspera: "respuesta" },
          }),
        );
        expect(speechText(yes.json)).toBe(
          "actividad sí Di respondo y luego tu respuesta.",
        );
        expect(speechText(no.json)).toBe(
          "actividad no Di respondo y luego tu respuesta.",
        );
        const bodies = callsTo(spy, "/alexa/actividad").map((call) =>
          JSON.parse(String((call[1] as RequestInit).body)),
        );
        expect(bodies[0]).toEqual({ accion: "responder", texto: "sí" });
        expect(bodies[1]).toEqual({ accion: "responder", texto: "no" });
        expect(callsTo(spy, "/alexa/turno")).toHaveLength(0);
      },
    );
  });

  it("outside conversation, yes and no join an activity by name", async () => {
    await withFetch(
      async (_input, init) => {
        const body = JSON.parse(String(init?.body ?? "{}")) as {
          accion?: string;
          perfil?: string;
        };
        return new Response(
          JSON.stringify({
            ok: true,
            estado: "abierta",
            decir: `unido ${body.perfil ?? body.accion}`,
            turno: "ana",
            espera_respuesta: true,
          }),
          { status: 200 },
        );
      },
      async (spy) => {
        const yes = await postGroki(
          grokiEnvelope({
            intentName: "AMAZON.YesIntent",
            attributes: { grokiActividadEspera: "nombre" },
          }),
        );
        const no = await postGroki(
          grokiEnvelope({
            intentName: "AMAZON.NoIntent",
            attributes: { grokiActividadEspera: "nombre" },
          }),
        );
        expect(speechText(yes.json)).toBe(
          "unido sí Di respondo y luego tu respuesta.",
        );
        expect(speechText(no.json)).toBe(
          "unido no Di respondo y luego tu respuesta.",
        );
        const bodies = callsTo(spy, "/alexa/actividad").map((call) =>
          JSON.parse(String((call[1] as RequestInit).body)),
        );
        expect(bodies[0]).toEqual({ accion: "unirse", perfil: "sí" });
        expect(bodies[1]).toEqual({ accion: "unirse", perfil: "no" });
        expect(callsTo(spy, "/alexa/turno")).toHaveLength(0);
      },
    );
  });

  it("outside conversation, yes and no are unrecognized", async () => {
    await withFetch(
      async () => new Response("{}", { status: 500 }),
      async (spy) => {
        const yes = await postGroki(
          grokiEnvelope({ intentName: "AMAZON.YesIntent" }),
        );
        const no = await postGroki(
          grokiEnvelope({ intentName: "AMAZON.NoIntent" }),
        );
        expect(yes.json.response.shouldEndSession).toBe(false);
        expect(no.json.response.shouldEndSession).toBe(false);
        expect(speechText(yes.json)).toMatch(/No te entendí/);
        expect(speechText(no.json)).toMatch(/No te entendí/);
        expect(callsTo(spy, "/alexa/turno")).toHaveLength(0);
      },
    );
  });

  it("outside conversation, pedido still posts to /alexa/pedido", async () => {
    await withFetch(
      async () =>
        new Response(
          JSON.stringify({ ok: true, tipo: "pedido", estado: "aceptado" }),
          { status: 200 },
        ),
      async (spy) => {
        const res = await postGroki(
          grokiEnvelope({
            intentName: "GrokiPedidoIntent",
            pedido: "qué hora es",
          }),
        );
        expect(speechText(res.json)).toBe("Listo, se lo paso a Groki.");
        expect(String(callsTo(spy, "/alexa/pedido")[0]![0])).toBe(PEDIDO_URL);
        expect(callsTo(spy, "/alexa/turno")).toHaveLength(0);
      },
    );
  });

  it("Chief skill still posts a pedido-free wake and does not use /alexa/turno", async () => {
    await withFetch(
      async () => new Response("{}", { status: 200 }),
      async (spy) => {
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
                  slots: { query: { name: "query", value: "hola" } },
                },
              },
            }),
          }),
          testConfig(),
        );
        expect(res.status).toBe(200);
        expect(callsTo(spy, "/alexa/turno")).toHaveLength(0);
        expect(callsTo(spy, "/alexa/pedido")).toHaveLength(0);
      },
    );
  });
});

describe("Groki conversation interaction model", () => {
  it("adds GrokiConversarIntent, Yes, No, and conversation samples", () => {
    const model = JSON.parse(
      readFileSync(
        join(
          __dirname,
          "..",
          "skill-package-groki/interactionModels/custom/es-ES.json",
        ),
        "utf8",
      ),
    ) as {
      interactionModel: {
        languageModel: {
          intents: Array<{ name: string; samples?: string[] }>;
          types?: Array<{
            name: string;
            values?: Array<{ name: { value: string } }>;
          }>;
        };
      };
    };
    const intents = model.interactionModel.languageModel.intents;
    const conversar = intents.find((intent) => intent.name === "GrokiConversarIntent");
    expect(conversar?.samples).toEqual([
      "conversemos",
      "hablemos",
      "conversemos con groki",
      "hablemos con groki",
      "quiero conversar con groki",
      "quiero hablar con groki",
    ]);
    expect(intents.some((intent) => intent.name === "AMAZON.YesIntent")).toBe(
      true,
    );
    expect(intents.some((intent) => intent.name === "AMAZON.NoIntent")).toBe(
      true,
    );
    const values =
      model.interactionModel.languageModel.types
        ?.find((type) => type.name === "RESPUESTA_GROKI")
        ?.values?.map((item) => item.name.value) ?? [];
    for (const sample of [
      "gracias",
      "chau",
      "hola gemi",
      "hola groki",
      "prende la tele",
      "qué hay hoy",
      "qué dijeron los bots",
    ]) {
      expect(values).toContain(sample);
    }
  });
});

function cuentoPauseOk(): Record<string, unknown> {
  return {
    ok: true,
    sesion: "cuento-1",
    estado: "pausado",
    texto: "Pausamos el cuento.",
    escuchar: false,
    fin: true,
    parte: 1,
  };
}

function onlyConversation(
  attributes: Record<string, unknown> | undefined,
  sesion: string,
): void {
  expect(attributes).toEqual({ [SESION_ATTR]: sesion });
}

describe("Groki conversation opens after pausing what is already open", () => {
  it("conversemos during a story pauses the story, opens conversation, and the next turn posts /alexa/turno", async () => {
    await withFetch(
      async (input) => {
        const url = String(input);
        if (url === CUENTO_URL) {
          return new Response(JSON.stringify(cuentoPauseOk()), { status: 200 });
        }
        if (url === TURNO_URL) {
          return new Response(JSON.stringify(turnoOk("Sigo en la charla.")), {
            status: 200,
          });
        }
        return new Response("{}", { status: 500 });
      },
      async (spy) => {
        const opened = await postGroki(
          grokiEnvelope({
            intentName: "GrokiConversarIntent",
            attributes: {
              grokiCuentoSesion: "cuento-1",
              grokiCuentoPregunta: "¿Sigo?",
            },
          }),
        );
        const sesion = String(opened.json.sessionAttributes?.[SESION_ATTR]);
        expect(speechText(opened.json)).toBe(ASK);
        expect(opened.json.response.shouldEndSession).toBe(false);
        onlyConversation(opened.json.sessionAttributes, sesion);
        expect(
          JSON.parse(String((callsTo(spy, "/alexa/cuento")[0]![1] as RequestInit).body)),
        ).toEqual({ accion: "pausar", sesion: "cuento-1" });
        const next = await postGroki(
          grokiEnvelope({
            intentName: "GrokiCaptureIntent",
            SearchQuery: "qué hay hoy",
            attributes: opened.json.sessionAttributes,
          }),
        );
        expect(speechText(next.json)).toBe("Sigo en la charla.");
        expect(turnoBodies(spy)).toEqual([
          { sesion, aparato: DEVICE, texto: "qué hay hoy" },
        ]);
      },
    );
  });

  it("conversemos during a game saves the game pause, opens conversation, and the next turn posts /alexa/turno", async () => {
    await withFetch(
      async (input) => {
        const url = String(input);
        if (url === PAUSA_URL) {
          return new Response(JSON.stringify({ ok: true, pausa: null }), {
            status: 200,
          });
        }
        if (url === TURNO_URL) {
          return new Response(JSON.stringify(turnoOk("Seguimos hablando.")), {
            status: 200,
          });
        }
        return new Response("{}", { status: 500 });
      },
      async (spy) => {
        const opened = await postGroki(
          grokiEnvelope({
            intentName: "GrokiConversarIntent",
            attributes: {
              juego: "trivia",
              turno: 2,
              puntaje: 1,
              pista: "0",
            },
          }),
        );
        const sesion = String(opened.json.sessionAttributes?.[SESION_ATTR]);
        expect(speechText(opened.json)).toBe(ASK);
        onlyConversation(opened.json.sessionAttributes, sesion);
        expect(
          JSON.parse(String((callsTo(spy, "/alexa/pausa")[0]![1] as RequestInit).body)),
        ).toEqual({
          accion: "guardar",
          aparato: DEVICE,
          pausa: {
            tipo: "juego",
            juego: "trivia",
            turno: 2,
            puntaje: 1,
            pista: "0",
          },
        });
        const next = await postGroki(
          grokiEnvelope({
            intentName: "GrokiCaptureIntent",
            SearchQuery: "prende la tele",
            attributes: opened.json.sessionAttributes,
          }),
        );
        expect(speechText(next.json)).toBe("Seguimos hablando.");
        expect(turnoBodies(spy)).toEqual([
          { sesion, aparato: DEVICE, texto: "prende la tele" },
        ]);
      },
    );
  });

  it("conversemos during an activity wait saves the wait, opens conversation without grokiActividadEspera, and the next turn posts /alexa/turno", async () => {
    await withFetch(
      async (input) => {
        const url = String(input);
        if (url === PAUSA_URL) {
          return new Response(JSON.stringify({ ok: true, pausa: null }), {
            status: 200,
          });
        }
        if (url === TURNO_URL) {
          return new Response(JSON.stringify(turnoOk("Dime.")), { status: 200 });
        }
        return new Response("{}", { status: 500 });
      },
      async (spy) => {
        const opened = await postGroki(
          grokiEnvelope({
            intentName: "GrokiConversarIntent",
            attributes: { grokiActividadEspera: "respuesta" },
          }),
        );
        const sesion = String(opened.json.sessionAttributes?.[SESION_ATTR]);
        expect(speechText(opened.json)).toBe(ASK);
        onlyConversation(opened.json.sessionAttributes, sesion);
        expect(opened.json.sessionAttributes?.grokiActividadEspera).toBeUndefined();
        expect(
          JSON.parse(String((callsTo(spy, "/alexa/pausa")[0]![1] as RequestInit).body)),
        ).toEqual({
          accion: "guardar",
          aparato: DEVICE,
          pausa: { tipo: "actividad", espera: "respuesta" },
        });
        const next = await postGroki(
          grokiEnvelope({
            intentName: "GrokiCaptureIntent",
            SearchQuery: "ocho",
            attributes: opened.json.sessionAttributes,
          }),
        );
        expect(speechText(next.json)).toBe("Dime.");
        expect(turnoBodies(spy)).toEqual([
          { sesion, aparato: DEVICE, texto: "ocho" },
        ]);
        expect(callsTo(spy, "/alexa/actividad")).toHaveLength(0);
      },
    );
  });

  it("if the story pause fails, conversation stays closed and the story attributes remain", async () => {
    await withFetch(
      async () => new Response("nope", { status: 500 }),
      async (spy) => {
        const opened = await postGroki(
          grokiEnvelope({
            intentName: "GrokiConversarIntent",
            attributes: {
              grokiCuentoSesion: "cuento-1",
              grokiCuentoPregunta: "¿Sigo?",
            },
          }),
        );
        expect(speechText(opened.json)).toBe(PAUSE_FAILED);
        expect(opened.json.response.shouldEndSession).toBe(false);
        expect(opened.json.sessionAttributes).toEqual({
          grokiCuentoSesion: "cuento-1",
          grokiCuentoPregunta: "¿Sigo?",
        });
        expect(callsTo(spy, "/alexa/turno")).toHaveLength(0);
      },
    );
  });

  it("if the game pause fails, conversation stays closed and the game stays open", async () => {
    await withFetch(
      async () => new Response("nope", { status: 500 }),
      async (spy) => {
        const opened = await postGroki(
          grokiEnvelope({
            intentName: "GrokiConversarIntent",
            attributes: {
              juego: "trivia",
              turno: 2,
              puntaje: 1,
              pista: "0",
            },
          }),
        );
        expect(speechText(opened.json)).toBe(PAUSE_FAILED);
        expect(opened.json.response.shouldEndSession).toBe(false);
        expect(opened.json.sessionAttributes).toEqual({
          juego: "trivia",
          turno: 2,
          puntaje: 1,
          pista: "0",
        });
        expect(callsTo(spy, "/alexa/turno")).toHaveLength(0);
      },
    );
  });

  it("if the activity pause fails, conversation stays closed and the wait remains", async () => {
    await withFetch(
      async () => new Response("nope", { status: 500 }),
      async (spy) => {
        const opened = await postGroki(
          grokiEnvelope({
            intentName: "GrokiConversarIntent",
            attributes: { grokiActividadEspera: "nombre" },
          }),
        );
        expect(speechText(opened.json)).toBe(PAUSE_FAILED);
        expect(opened.json.response.shouldEndSession).toBe(false);
        expect(opened.json.sessionAttributes).toEqual({
          grokiActividadEspera: "nombre",
        });
        expect(callsTo(spy, "/alexa/turno")).toHaveLength(0);
      },
    );
  });

  it("without deviceId, conversemos keeps an open story and does not pause", async () => {
    await withFetch(
      async () => new Response("{}", { status: 500 }),
      async (spy) => {
        const opened = await postGroki(
          grokiEnvelope({
            intentName: "GrokiConversarIntent",
            deviceId: null,
            attributes: {
              grokiCuentoSesion: "cuento-1",
              grokiCuentoPregunta: "¿Sigo?",
            },
          }),
        );
        expect(speechText(opened.json)).toBe(NO_DEVICE);
        expect(opened.json.response.shouldEndSession).toBe(false);
        expect(opened.json.sessionAttributes).toEqual({
          grokiCuentoSesion: "cuento-1",
          grokiCuentoPregunta: "¿Sigo?",
        });
        expect(spy).toHaveBeenCalledTimes(0);
      },
    );
  });

  it("a confirmation reply reasks with a short yes-or-no prompt, and a normal reply still reasks Qué hago", async () => {
    await withFetch(
      async (_input, init) => {
        const body = JSON.parse(String(init?.body ?? "{}")) as { texto?: string };
        if (body.texto === "hola") {
          return new Response(JSON.stringify(turnoOk("Hola, sigo aquí.")), {
            status: 200,
          });
        }
        return new Response(JSON.stringify(turnoOk("¿Lo envío?", true, true)), {
          status: 200,
        });
      },
      async () => {
        const opened = await openConversation();
        const normal = await postGroki(
          grokiEnvelope({
            intentName: "GrokiCaptureIntent",
            SearchQuery: "hola",
            attributes: opened.attributes,
          }),
        );
        expect(speechText(normal.json)).toBe("Hola, sigo aquí.");
        expect(normal.json.response.reprompt?.outputSpeech?.text).toBe(ASK);
        const asked = await postGroki(
          grokiEnvelope({
            intentName: "GrokiCaptureIntent",
            SearchQuery: "dile a un bot que revise",
            attributes: normal.json.sessionAttributes,
          }),
        );
        expect(speechText(asked.json)).toBe("¿Lo envío?");
        expect(asked.json.response.reprompt?.outputSpeech?.text).toBe(
          CONFIRM_REPROMPT,
        );
      },
    );
  });

  it("keeps one turn timeout, one timeout clip, and one sesion pattern", () => {
    const turno = readFileSync(
      join(__dirname, "..", "src/groki-turno.ts"),
      "utf8",
    );
    const robot = readFileSync(
      join(__dirname, "..", "src/robot-groki.ts"),
      "utf8",
    );
    const skill = readFileSync(
      join(__dirname, "..", "src/groki-skill.ts"),
      "utf8",
    );
    expect(turno.includes("GROKI_TURNO_TIMEOUT_MS")).toBe(false);
    expect(turno.includes("function grokiTurnoTimeoutMs")).toBe(false);
    expect(robot.includes("export const GROKI_TURNO_TIMEOUT_MS = 6000")).toBe(
      true,
    );
    expect(robot.split("function grokiTurnoTimeoutMs").length - 1).toBe(1);
    expect(skill.includes("function grokiTurnoTimeoutMs")).toBe(false);
    expect(robot.includes("/^[A-Za-z0-9_-]{1,64}$/")).toBe(true);
    expect(turno.includes("/^[A-Za-z0-9_-]{1,64}$/")).toBe(false);
    expect(robot.split("/^[A-Za-z0-9_-]{1,64}$/").length - 1).toBe(1);
  });
});
