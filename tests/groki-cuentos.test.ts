import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadConfig } from "../src/config.js";
import { handleHttpRequest } from "../src/http-app.js";
import { GROKI_SPEECH } from "../src/groki-skill.js";
import { SPEECH } from "../src/speech.js";
import { postGrokiCuento } from "../src/groki-cuentos.js";

const __dirname = dirname(fileURLToPath(import.meta.url));

const BOTS_SKILL_ID = "amzn1.ask.skill.test-app-id";
const GROKI_SKILL_ID = "amzn1.ask.skill.groki-skill-id";
const BRIDGE = "https://bridge.example/alexa/canciones";
const AUDIO = "https://bridge.example/medios/ticket-1";
const WEBHOOK = "https://example.com/chief-hook";
const CUENTO_URL = "https://bridge.example/alexa/cuento";
const SESION = "sesion-cuento-1";
const PARTE_1 =
  "Esta noche les leo el cuento de Nemo. Nemo nadó hasta el arrecife. ¿Qué encontró Nemo?";
const PREGUNTA_1 = "¿Qué encontró Nemo?";
const PARTE_2 =
  "Nemo encontró una concha. Otro día les cuento el resto.";
const PREGUNTA_REPETIR = "Ya no quedan cuentos nuevos. ¿Quieren repetir uno?";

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
      type: options.type ?? "IntentRequest",
      requestId: "amzn1.echo-api.request.cuento",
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
      directives?: unknown[];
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
        directives?: unknown[];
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

function cuentoOk(options: {
  sesion?: string;
  texto: string;
  escuchar: boolean;
  fin: boolean;
  estado:
    | "en_curso"
    | "completo"
    | "pausado"
    | "preguntar_repetir"
    | "sin_biblioteca";
  parte?: 1 | 2 | 3;
}) {
  return {
    ok: true,
    sesion: options.sesion ?? SESION,
    texto: options.texto,
    escuchar: options.escuchar,
    fin: options.fin,
    estado: options.estado,
    parte: options.parte ?? 1,
  };
}

function postedBodies(spy: ReturnType<typeof vi.fn>) {
  return spy.mock.calls
    .filter((call) => String(call[0]) === CUENTO_URL)
    .map((call) => JSON.parse(String((call[1] as RequestInit).body)));
}

function cancionesCalls(spy: ReturnType<typeof vi.fn>) {
  return spy.mock.calls.filter((call) =>
    String(call[0]).includes("/alexa/canciones"),
  );
}

function cuentoSession() {
  return {
    grokiCuentoSesion: SESION,
    grokiCuentoPregunta: PREGUNTA_1,
  };
}

describe("written Groki stories", () => {
  it.each([
    ["GrokiCaptureIntent", "cuéntame un cuento de Nemo", undefined],
    ["GrokiCuentoIntent", undefined, "de Nemo"],
    ["GrokiCaptureIntent", "un cuento de Los Thitos", undefined],
  ] as const)(
    "%s %s posts iniciar with pedido normal",
    async (intentName, search, query) => {
      await withFetch(
        async () =>
          new Response(
            JSON.stringify(
              cuentoOk({
                texto: PARTE_1,
                escuchar: true,
                fin: false,
                estado: "en_curso",
              }),
            ),
            { status: 200 },
          ),
        async (spy) => {
          const { json } = await postGroki(
            grokiEnvelope({
              intentName,
              SearchQuery: search,
              query,
            }),
          );
          expect(postedBodies(spy)).toEqual([
            { accion: "iniciar", pedido: "normal", repetir: false },
          ]);
          expect(cancionesCalls(spy)).toHaveLength(0);
          expect(speechText(json)).toBe(PARTE_1);
        },
      );
    },
  );

  it.each([
    ["un cuento de Phoebe", "phoebe"],
    ["un cuento cortito", "phoebe"],
    ["un cuento de princesas", "princesas"],
    ["cuéntame un cuento de Nemo otra vez", "normal"],
  ] as const)("%s maps pedido and repetir", async (phrase, pedido) => {
    await withFetch(
      async () =>
        new Response(
          JSON.stringify(
            cuentoOk({
              texto: PARTE_1,
              escuchar: true,
              fin: false,
              estado: "en_curso",
            }),
          ),
          { status: 200 },
        ),
      async (spy) => {
        await postGroki(
          grokiEnvelope({
            intentName: "GrokiCaptureIntent",
            SearchQuery: phrase,
          }),
        );
        const repetir = phrase.includes("otra vez");
        expect(postedBodies(spy)).toEqual([
          { accion: "iniciar", pedido, repetir },
        ]);
      },
    );
  });

  it("pon un cuento without backup marks still requests audio", async () => {
    await withFetch(
      async () =>
        new Response(JSON.stringify({ url: AUDIO, token: "" }), { status: 200 }),
      async (spy) => {
        const { json } = await postGroki(
          grokiEnvelope({
            intentName: "GrokiCuentoIntent",
            query: "pon un cuento",
          }),
        );
        expect(postedBodies(spy)).toHaveLength(0);
        expect(cancionesCalls(spy).length).toBeGreaterThan(0);
        expect(json.response.directives?.[0]).toMatchObject({
          type: "AudioPlayer.Play",
        });
      },
    );
  });

  it("start with escuchar true keeps the mic open and stores sesion", async () => {
    await withFetch(
      async () =>
        new Response(
          JSON.stringify(
            cuentoOk({
              texto: PARTE_1,
              escuchar: true,
              fin: false,
              estado: "en_curso",
            }),
          ),
          { status: 200 },
        ),
      async () => {
        const { json } = await postGroki(
          grokiEnvelope({
            intentName: "GrokiCaptureIntent",
            SearchQuery: "cuéntame un cuento de Nemo",
          }),
        );
        expect(json.response.shouldEndSession).toBe(false);
        expect(repromptText(json)).toBe(PREGUNTA_1);
        expect(json.sessionAttributes).toEqual({
          grokiCuentoSesion: SESION,
          grokiCuentoPregunta: PREGUNTA_1,
        });
      },
    );
  });

  it("the next spoken turn posts seguir with the answer", async () => {
    await withFetch(
      async () =>
        new Response(
          JSON.stringify(
            cuentoOk({
              texto: PARTE_2,
              escuchar: false,
              fin: true,
              estado: "completo",
              parte: 2,
            }),
          ),
          { status: 200 },
        ),
      async (spy) => {
        const { json } = await postGroki(
          grokiEnvelope({
            intentName: "GrokiCaptureIntent",
            SearchQuery: "una concha",
            attributes: cuentoSession(),
          }),
        );
        expect(postedBodies(spy)).toEqual([
          {
            accion: "seguir",
            sesion: SESION,
            respuesta: "una concha",
            silencio: false,
          },
        ]);
        expect(speechText(json)).toBe(PARTE_2);
        expect(json.response.shouldEndSession).toBe(true);
      },
    );
  });

  it("a turn without text while waiting posts seguir with silencio true", async () => {
    await withFetch(
      async () =>
        new Response(
          JSON.stringify(
            cuentoOk({
              texto: PARTE_2,
              escuchar: false,
              fin: true,
              estado: "completo",
              parte: 2,
            }),
          ),
          { status: 200 },
        ),
      async (spy) => {
        await postGroki(
          grokiEnvelope({
            intentName: "GrokiCaptureIntent",
            SearchQuery: "",
            attributes: cuentoSession(),
          }),
        );
        expect(postedBodies(spy)).toEqual([
          {
            accion: "seguir",
            sesion: SESION,
            respuesta: "",
            silencio: true,
          },
        ]);
      },
    );
  });

  it("SessionEndedRequest during the wait posts pausar", async () => {
    await withFetch(
      async () =>
        new Response(
          JSON.stringify(
            cuentoOk({
              texto: "Pausamos el cuento.",
              escuchar: false,
              fin: true,
              estado: "pausado",
            }),
          ),
          { status: 200 },
        ),
      async (spy) => {
        const { json } = await postGroki(
          grokiEnvelope({
            type: "SessionEndedRequest",
            attributes: cuentoSession(),
          }),
        );
        expect(postedBodies(spy)).toEqual([
          { accion: "pausar", sesion: SESION },
        ]);
        expect(json.response.shouldEndSession).toBe(true);
        expect(speechText(json)).toBeUndefined();
      },
    );
  });

  it("preguntar_repetir leaves the microphone open", async () => {
    await withFetch(
      async () =>
        new Response(
          JSON.stringify(
            cuentoOk({
              texto: PREGUNTA_REPETIR,
              escuchar: true,
              fin: false,
              estado: "preguntar_repetir",
            }),
          ),
          { status: 200 },
        ),
      async () => {
        const { json } = await postGroki(
          grokiEnvelope({
            intentName: "GrokiCaptureIntent",
            SearchQuery: "cuéntame un cuento de Nemo",
          }),
        );
        expect(speechText(json)).toBe(PREGUNTA_REPETIR);
        expect(json.response.shouldEndSession).toBe(false);
        expect(json.sessionAttributes?.grokiCuentoSesion).toBe(SESION);
      },
    );
  });

  it("fin true closes the session", async () => {
    await withFetch(
      async () =>
        new Response(
          JSON.stringify(
            cuentoOk({
              sesion: "",
              texto: "No hay cuentos para leer.",
              escuchar: false,
              fin: true,
              estado: "sin_biblioteca",
            }),
          ),
          { status: 200 },
        ),
      async () => {
        const { json } = await postGroki(
          grokiEnvelope({
            intentName: "GrokiCaptureIntent",
            SearchQuery: "cuéntame un cuento de Nemo",
          }),
        );
        expect(speechText(json)).toBe("No hay cuentos para leer.");
        expect(json.response.shouldEndSession).toBe(true);
        expect(json.sessionAttributes?.grokiCuentoSesion).toBeUndefined();
      },
    );
  });

  it("a bridge error says a brief phrase and does not invent the story", async () => {
    await withFetch(
      async () =>
        new Response(JSON.stringify({ ok: false, error: "bad_request" }), {
          status: 400,
        }),
      async () => {
        const { json } = await postGroki(
          grokiEnvelope({
            intentName: "GrokiCaptureIntent",
            SearchQuery: "cuéntame un cuento de Nemo",
          }),
        );
        expect(speechText(json)).toBe(GROKI_SPEECH.cuentoFailed);
        expect(speechText(json)).not.toContain("Nemo nadó");
        expect(json.response.shouldEndSession).toBe(true);
      },
    );
  });

  it("Resume during a written story posts seguir with silence", async () => {
    await withFetch(
      async () =>
        new Response(
          JSON.stringify(
            cuentoOk({
              texto: PARTE_2,
              escuchar: true,
              fin: false,
              estado: "en_curso",
            }),
          ),
          { status: 200 },
        ),
      async (spy) => {
        const { json } = await postGroki(
          grokiEnvelope({
            intentName: "AMAZON.ResumeIntent",
            attributes: cuentoSession(),
          }),
        );
        expect(postedBodies(spy)).toEqual([
          {
            accion: "seguir",
            sesion: SESION,
            respuesta: "",
            silencio: true,
          },
        ]);
        expect(speechText(json)).toBe(PARTE_2);
      },
    );
  });

  it("Pause during a written story posts pausar and closes", async () => {
    await withFetch(
      async () =>
        new Response(
          JSON.stringify(
            cuentoOk({
              texto: "Pausamos el cuento.",
              escuchar: false,
              fin: true,
              estado: "pausado",
            }),
          ),
          { status: 200 },
        ),
      async (spy) => {
        const { json } = await postGroki(
          grokiEnvelope({
            intentName: "AMAZON.PauseIntent",
            attributes: cuentoSession(),
          }),
        );
        expect(postedBodies(spy)).toEqual([
          { accion: "pausar", sesion: SESION },
        ]);
        expect(speechText(json)).toBe("Pausamos el cuento.");
        expect(json.response.shouldEndSession).toBe(true);
      },
    );
  });

  it("stop during a written story posts pausar and closes", async () => {
    await withFetch(
      async () =>
        new Response(
          JSON.stringify(
            cuentoOk({
              texto: "Pausamos el cuento.",
              escuchar: false,
              fin: true,
              estado: "pausado",
            }),
          ),
          { status: 200 },
        ),
      async (spy) => {
        const { json } = await postGroki(
          grokiEnvelope({
            intentName: "AMAZON.StopIntent",
            attributes: cuentoSession(),
          }),
        );
        expect(postedBodies(spy)).toEqual([
          { accion: "pausar", sesion: SESION },
        ]);
        expect(speechText(json)).toBe("Pausamos el cuento.");
        expect(json.response.shouldEndSession).toBe(true);
      },
    );
  });

  it("sends the same bearer and access headers as the other bridge posts", async () => {
    await withFetch(
      async () =>
        new Response(
          JSON.stringify(
            cuentoOk({
              texto: PARTE_1,
              escuchar: true,
              fin: false,
              estado: "en_curso",
            }),
          ),
          { status: 200 },
        ),
      async (spy) => {
        await postGroki(
          grokiEnvelope({
            intentName: "GrokiCaptureIntent",
            SearchQuery: "cuéntame un cuento de Nemo",
          }),
        );
        const init = spy.mock.calls.find(
          (call) => String(call[0]) === CUENTO_URL,
        )?.[1] as RequestInit;
        expect(init.method).toBe("POST");
        expect(init.headers).toMatchObject({
          Authorization: "Bearer bridge-token",
          "CF-Access-Client-Id": "cf-id",
          "CF-Access-Client-Secret": "cf-secret",
          "Content-Type": "application/json",
        });
      },
    );
  });

  it("does not send nino unless a fictional alias is known", async () => {
    await withFetch(
      async () =>
        new Response(
          JSON.stringify(
            cuentoOk({
              texto: PARTE_1,
              escuchar: true,
              fin: false,
              estado: "en_curso",
            }),
          ),
          { status: 200 },
        ),
      async (spy) => {
        await postGroki(
          grokiEnvelope({
            intentName: "GrokiCaptureIntent",
            SearchQuery: "cuéntame un cuento de Nemo",
          }),
        );
        expect(postedBodies(spy)[0]).not.toHaveProperty("nino");
        expect(JSON.stringify(postedBodies(spy)[0])).not.toMatch(
          /perfiluno|peque1/,
        );
      },
    );
  });
});

describe("written story model samples", () => {
  it("keeps pon un cuento and adds backup phrase samples", () => {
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
        languageModel: { intents: Array<{ name: string; samples?: string[] }> };
      };
    };
    const cuento = model.interactionModel.languageModel.intents.find(
      (intent) => intent.name === "GrokiCuentoIntent",
    );
    expect(cuento?.samples).toEqual(
      expect.arrayContaining([
        "pon un cuento",
        "cuéntame un cuento {query}",
        "un cuento {query}",
        "un cuento de {query}",
      ]),
    );
  });
});

describe("audio failure speech stays available", () => {
  it("still uses the audio failure phrase for pon un cuento", async () => {
    await withFetch(
      async () => new Response("nope", { status: 500 }),
      async () => {
        const { json } = await postGroki(
          grokiEnvelope({
            intentName: "GrokiCuentoIntent",
            query: "pon un cuento",
          }),
        );
        expect(speechText(json)).toBe(SPEECH.audioFailed);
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

  it("cuento POST treats 429, 503, other errors, and extra keys as failed", async () => {
    const cases: Array<{ status: number; body: unknown }> = [
      { status: 429, body: { ok: false, error: "rate_limited" } },
      { status: 503, body: { ok: false, error: "robot_unavailable" } },
      { status: 503, body: { ok: false, error: "busy" } },
      { status: 500, body: { ok: false } },
      {
        status: 200,
        body: {
          ...cuentoOk({
            texto: PARTE_1,
            escuchar: true,
            fin: false,
            estado: "en_curso",
          }),
          extra: true,
        },
      },
    ];
    for (const item of cases) {
      const result = await postGrokiCuento(
        bridge,
        { accion: "iniciar", pedido: "normal", repetir: false },
        6000,
        async () => new Response(JSON.stringify(item.body), { status: item.status }),
      );
      expect(result).toEqual({ ok: false, reason: "failed" });
    }
  });
});

describe("CAL-1327 written story pause", () => {
  it("opening a written story deletes a saved pause for that device", async () => {
    await withFetch(
      async (input) => {
        if (String(input) === "https://bridge.example/alexa/pausa") {
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }
        return new Response(
          JSON.stringify(
            cuentoOk({
              texto: PARTE_1,
              escuchar: true,
              fin: false,
              estado: "en_curso",
            }),
          ),
          { status: 200 },
        );
      },
      async (spy) => {
        const { json } = await postGroki(
          grokiEnvelope({
            intentName: "GrokiCaptureIntent",
            SearchQuery: "cuéntame un cuento de Nemo",
            deviceId: "amzn1.ask.device.test-device",
          }),
        );
        expect(json.sessionAttributes?.grokiCuentoSesion).toBe(SESION);
        expect(
          spy.mock.calls.some((call) => {
            if (String(call[0]) !== "https://bridge.example/alexa/pausa") {
              return false;
            }
            const body = JSON.parse(String((call[1] as RequestInit).body)) as {
              accion: string;
              aparato: string;
            };
            return (
              body.accion === "borrar" &&
              body.aparato === "amzn1.ask.device.test-device"
            );
          }),
        ).toBe(true);
      },
    );
  });

  it("a finished written story still deletes the saved pause", async () => {
    await withFetch(
      async (input) => {
        if (String(input) === "https://bridge.example/alexa/pausa") {
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }
        return new Response(
          JSON.stringify(
            cuentoOk({
              texto: PARTE_2,
              escuchar: false,
              fin: true,
              estado: "completo",
            }),
          ),
          { status: 200 },
        );
      },
      async (spy) => {
        const { json } = await postGroki(
          grokiEnvelope({
            intentName: "GrokiCaptureIntent",
            SearchQuery: "cuéntame un cuento de Nemo",
            deviceId: "amzn1.ask.device.test-device",
          }),
        );
        expect(json.sessionAttributes?.grokiCuentoSesion).toBeUndefined();
        expect(json.response.shouldEndSession).toBe(true);
        expect(
          spy.mock.calls.some((call) => {
            if (String(call[0]) !== "https://bridge.example/alexa/pausa") {
              return false;
            }
            const body = JSON.parse(String((call[1] as RequestInit).body)) as {
              accion: string;
            };
            return body.accion === "borrar";
          }),
        ).toBe(true);
      },
    );
  });
});
