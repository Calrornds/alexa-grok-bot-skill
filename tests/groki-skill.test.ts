import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { loadConfig } from "../src/config.js";
import { handleHttpRequest } from "../src/http-app.js";
import { parseGrokiCommand, GROKI_NAME_VARIANTS } from "../src/groki-comandos.js";
import { fetchGrokiCanciones, postGrokiAccion, postGrokiPedido } from "../src/robot-groki.js";
import { EMOCIONES, emocionFromSpanish } from "../src/groki-comandos.js";
import { GROKI_SPEECH } from "../src/groki-skill.js";
import { SPEECH } from "../src/speech.js";
import worker from "../src/worker.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const fixturesDir = join(__dirname, "..", "fixtures");

const BOTS_SKILL_ID = "amzn1.ask.skill.test-app-id";
const GROKI_SKILL_ID = "amzn1.ask.skill.groki-skill-id";
const BRIDGE = "https://bridge.example/alexa/canciones";
const AUDIO = "https://bridge.example/medios/ticket-1";
const WEBHOOK = "https://example.com/chief-hook";

function loadFixture(name: string): unknown {
  return JSON.parse(readFileSync(join(fixturesDir, name), "utf8"));
}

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
  cara?: string;
  aviso?: string;
  pedido?: string;
  SearchQuery?: string;
  applicationId?: string;
  audioToken?: string;
  audioOffset?: number;
  deviceId?: string;
  attributes?: Record<string, unknown>;
}) {
  const applicationId = options.applicationId ?? GROKI_SKILL_ID;
  const slots: Record<string, { name: string; value?: string }> = {};
  if (options.query !== undefined) {
    slots.query = { name: "query", value: options.query };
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
  if (options.SearchQuery !== undefined) {
    slots.SearchQuery = { name: "SearchQuery", value: options.SearchQuery };
  }
  return {
    version: "1.0",
    session: {
      application: { applicationId },
      attributes: options.attributes,
    },
    context: {
      System: {
        application: { applicationId },
        device: options.deviceId ? { deviceId: options.deviceId } : undefined,
      },
      AudioPlayer: options.audioToken
        ? {
            token: options.audioToken,
            offsetInMilliseconds: options.audioOffset ?? 0,
            playerActivity: "PAUSED",
          }
        : undefined,
    },
    request: {
      type: options.type ?? "IntentRequest",
      requestId: "amzn1.echo-api.request.groki",
      timestamp: "2026-10-05T21:00:00Z",
      intent: options.intentName
        ? { name: options.intentName, slots }
        : undefined,
    },
  };
}

function speechText(result: {
  response: { outputSpeech?: { text?: string; ssml?: string; type?: string } };
}) {
  const speech = result.response.outputSpeech;
  if (!speech) return undefined;
  if (speech.text) return speech.text;
  if (speech.ssml) {
    return speech.ssml.replace(/<[^>]+>/g, "");
  }
  return undefined;
}

async function postPath(
  path: string,
  envelope: unknown,
  config = testConfig(),
): Promise<Response> {
  return handleHttpRequest(
    new Request(`http://127.0.0.1${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(envelope),
    }),
    config,
  );
}

function webhookCalls(spy: ReturnType<typeof vi.fn>): unknown[] {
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

function accionOk(accion: string, emocion?: string) {
  return emocion
    ? { ok: true, accion, emocion }
    : { ok: true, accion };
}

describe("Groki skill package", () => {
  it("skill-package-groki interaction model is valid JSON with invocation mi groki", () => {
    const raw = readFileSync(
      join(__dirname, "..", "skill-package-groki/interactionModels/custom/es-ES.json"),
      "utf8",
    );
    const model = JSON.parse(raw) as {
      interactionModel: {
        languageModel: {
          invocationName: string;
          intents: Array<{
            name: string;
            slots?: Array<{ name: string; type: string }>;
            samples?: string[];
          }>;
          types?: Array<{ name: string }>;
        };
      };
    };
    expect(model.interactionModel.languageModel.invocationName).toBe("mi groki");
    const names = model.interactionModel.languageModel.intents.map((intent) => intent.name);
    expect(names).toContain("GrokiCaptureIntent");
    expect(names).toContain("GrokiAvisoIntent");
    expect(names).toContain("GrokiPedidoIntent");
    expect(names).toContain("GrokiActividadIntent");
    expect(names).toContain("GrokiActividadEstadoIntent");
    expect(names).toContain("GrokiActividadUnirseIntent");
    expect(names).toContain("GrokiActividadResponderIntent");
    expect(names).toContain("GrokiActividadSalirIntent");
    const capture = model.interactionModel.languageModel.intents.find(
      (intent) => intent.name === "GrokiCaptureIntent",
    );
    expect(capture?.slots).toEqual([{ name: "SearchQuery", type: "RESPUESTA_GROKI" }]);
    expect(capture?.samples).toEqual([
      "{SearchQuery}",
      "es {SearchQuery}",
      "creo que es {SearchQuery}",
      "mi respuesta es {SearchQuery}",
    ]);
    expect(model.interactionModel.languageModel.types?.some((type) => type.name === "RESPUESTA_GROKI")).toBe(true);
    const aviso = model.interactionModel.languageModel.intents.find(
      (intent) => intent.name === "GrokiAvisoIntent",
    );
    expect(aviso?.slots).toEqual([{ name: "aviso", type: "AMAZON.SearchQuery" }]);
    const pedido = model.interactionModel.languageModel.intents.find(
      (intent) => intent.name === "GrokiPedidoIntent",
    );
    expect(pedido?.slots).toEqual([{ name: "pedido", type: "AMAZON.SearchQuery" }]);
  });

  it("skill-package-groki manifest points at /alexa-groki and AUDIO_PLAYER", () => {
    const manifest = JSON.parse(
      readFileSync(join(__dirname, "..", "skill-package-groki/skill.json"), "utf8"),
    ) as {
      manifest: {
        apis: { custom: { endpoint: { uri: string }; interfaces: Array<{ type: string }> } };
      };
    };
    expect(manifest.manifest.apis.custom.endpoint.uri).toMatch(/\/alexa-groki$/);
    expect(manifest.manifest.apis.custom.interfaces).toEqual([{ type: "AUDIO_PLAYER" }]);
  });
});

describe("POST /alexa-groki verification", () => {
  it("LaunchRequest greets as Groki and keeps the session open", async () => {
    const res = await postPath(
      "/alexa-groki",
      grokiEnvelope({ type: "LaunchRequest" }),
    );
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      response: { shouldEndSession?: boolean; outputSpeech?: { text?: string } };
    };
    expect(speechText(json)).toBe(GROKI_SPEECH.welcome);
    expect(json.response.shouldEndSession).toBe(false);
  });

  it("production without ALEXA_GROKI_SKILL_ID rejects every /alexa-groki request", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const config = loadConfig({
        NODE_ENV: "production",
        SKILL_APPLICATION_ID: BOTS_SKILL_ID,
        COS_WEBHOOK_URL: WEBHOOK,
      });
      await withFetch(async () => new Response("{}", { status: 200 }), async (spy) => {
        const res = await postPath(
          "/alexa-groki",
          grokiEnvelope({ type: "LaunchRequest" }),
          config,
        );
        expect(res.status).toBe(400);
        expect(((await res.json()) as { error: string }).error).toBe(
          "skill_id_not_configured",
        );
        expect(spy).not.toHaveBeenCalled();
      });
    } finally {
      errors.mockRestore();
    }
  });

  it("production unsigned POST /alexa-groki is rejected", async () => {
    const config = loadConfig({
      NODE_ENV: "production",
      SKILL_APPLICATION_ID: BOTS_SKILL_ID,
      ALEXA_GROKI_SKILL_ID: GROKI_SKILL_ID,
      COS_WEBHOOK_URL: WEBHOOK,
    });
    const res = await postPath(
      "/alexa-groki",
      grokiEnvelope({ type: "LaunchRequest" }),
      config,
    );
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBe(
      "invalid_alexa_signature",
    );
  });

  it("bots skill applicationId is rejected on /alexa-groki when both ids are set", async () => {
    await withFetch(async () => new Response("{}", { status: 200 }), async (spy) => {
      const res = await postPath(
        "/alexa-groki",
        grokiEnvelope({
          type: "LaunchRequest",
          applicationId: BOTS_SKILL_ID,
        }),
      );
      expect(res.status).toBe(400);
      expect(((await res.json()) as { error: string }).error).toBe(
        "invalid_application_id",
      );
      expect(spy).not.toHaveBeenCalled();
    });
  });

  it("Groki skill applicationId is rejected on /alexa when both ids are set", async () => {
    const envelope = loadFixture("launch.json") as {
      session: { application: { applicationId: string } };
      context: { System: { application: { applicationId: string } } };
    };
    envelope.session.application.applicationId = GROKI_SKILL_ID;
    envelope.context.System.application.applicationId = GROKI_SKILL_ID;
    await withFetch(async () => new Response("{}", { status: 200 }), async (spy) => {
      const res = await postPath("/alexa", envelope);
      expect(res.status).toBe(400);
      expect(((await res.json()) as { error: string }).error).toBe(
        "invalid_application_id",
      );
      expect(spy).not.toHaveBeenCalled();
    });
  });

  it("Worker maps ALEXA_GROKI_SKILL_ID from env", async () => {
    const res = await worker.fetch(
      new Request("https://example.workers.dev/alexa-groki", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          grokiEnvelope({ type: "LaunchRequest", applicationId: "amzn1.ask.skill.nope" }),
        ),
      }),
      {
        NODE_ENV: "development",
        DEV_SKIP_VERIFY: "1",
        MOCK_COS: "1",
        ALEXA_GROKI_SKILL_ID: GROKI_SKILL_ID,
      },
    );
    expect(res.status).toBe(400);
  });
});

describe("CAL-1325 characterization", () => {
  it("invalid JSON on /alexa-groki returns 400 invalid_json", async () => {
    const res = await handleHttpRequest(
      new Request("http://127.0.0.1/alexa-groki", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{",
      }),
      testConfig(),
    );
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBe("invalid_json");
  });

  it("missing application id on /alexa-groki returns 400 invalid_application_id", async () => {
    const envelope = grokiEnvelope({ type: "LaunchRequest" }) as {
      session?: unknown;
      context?: unknown;
    };
    delete envelope.session;
    delete envelope.context;
    const res = await postPath("/alexa-groki", envelope);
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBe(
      "invalid_application_id",
    );
  });

  it("handler error on /alexa-groki returns 200 with the bridge-failed phrase", async () => {
    const log = vi.spyOn(console, "log").mockImplementation((message) => {
      if (message === "[alexa-groki] response") {
        throw new Error("handler failed");
      }
    });
    try {
      const res = await postPath(
        "/alexa-groki",
        grokiEnvelope({ type: "LaunchRequest" }),
      );
      expect(res.status).toBe(200);
      expect(speechText(await res.json())).toBe(GROKI_SPEECH.bridgeFailed);
    } finally {
      log.mockRestore();
    }
  });

  it("wrong application id on /alexa-groki returns 400 invalid_application_id", async () => {
    const res = await postPath(
      "/alexa-groki",
      grokiEnvelope({
        type: "LaunchRequest",
        applicationId: "amzn1.ask.skill.someone-else",
      }),
    );
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBe(
      "invalid_application_id",
    );
  });

  it("the Groki skill id does not open /", async () => {
    const envelope = loadFixture("launch.json") as {
      session: { application: { applicationId: string } };
      context: { System: { application: { applicationId: string } } };
    };
    envelope.session.application.applicationId = GROKI_SKILL_ID;
    envelope.context.System.application.applicationId = GROKI_SKILL_ID;
    const res = await postPath("/", envelope);
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBe(
      "invalid_application_id",
    );
  });
});

describe("POST /alexa remains the bots skill", () => {
  it("AskIntent on /alexa still mock-wakes Chief and does not hit the Groki bridge accion route", async () => {
    const fetchImpl = vi.fn(async () => new Response("{}", { status: 200 }));
    const original = globalThis.fetch;
    globalThis.fetch = fetchImpl as unknown as typeof fetch;
    try {
      const res = await postPath("/alexa", loadFixture("ask-intent.json"), testConfig({ MOCK_COS: "0" }));
      expect(res.status).toBe(200);
      expect(speechText(await res.json())).toBe("Listo, Chief ya está en eso.");
      expect(fetchImpl).toHaveBeenCalledOnce();
      expect(String(fetchImpl.mock.calls[0]![0])).toBe(WEBHOOK);
    } finally {
      globalThis.fetch = original;
    }
  });

  it("POST / still serves the bots skill", async () => {
    const res = await postPath("/", loadFixture("launch.json"), testConfig({ MOCK_COS: "1" }));
    expect(res.status).toBe(200);
    expect(speechText(await res.json())).toBe(SPEECH.welcome);
  });
});

describe("Groki jukebox", () => {
  it("saved song requests GET the configured bridge URL with bailar=1", async () => {
    await withFetch(
      async () => new Response(JSON.stringify({ url: AUDIO, token: "" }), { status: 200 }),
      async (spy) => {
        const res = await postPath(
          "/alexa-groki",
          grokiEnvelope({
            intentName: "GrokiCaptureIntent",
            query: "pon la canción de cumpleaños",
          }),
        );
        expect(res.status).toBe(200);
        const json = (await res.json()) as {
          response: { directives?: Array<{ type: string; audioItem?: { stream?: { url?: string } } }> };
        };
        expect(json.response.directives?.[0]?.type).toBe("AudioPlayer.Play");
        expect(json.response.directives?.[0]?.audioItem?.stream?.url).toBe(AUDIO);
        const called = new URL(String(spy.mock.calls[0]![0]));
        expect(called.origin + called.pathname).toBe(BRIDGE);
        expect(called.searchParams.get("bailar")).toBe("1");
        expect(called.searchParams.get("q")).toBeTruthy();
        const headers = (spy.mock.calls[0]![1] as RequestInit).headers as Record<string, string>;
        expect(headers.Authorization).toBe("Bearer bridge-token");
        expect(headers["CF-Access-Client-Id"]).toBe("cf-id");
        expect(headers["CF-Access-Client-Secret"]).toBe("cf-secret");
        expect((spy.mock.calls[0]![1] as RequestInit).redirect).toBe("error");
        expect(webhookCalls(spy)).toHaveLength(0);
      },
    );
  });

  it.each([
    "pon mi última canción",
    "pon la música",
    "pon música",
    "pon una canción de Groki",
  ])("%s adds bailar=1", async (phrase) => {
    await withFetch(
      async () => new Response(JSON.stringify({ url: AUDIO, token: "" }), { status: 200 }),
      async (spy) => {
        await postPath(
          "/alexa-groki",
          grokiEnvelope({ intentName: "GrokiJukeboxIntent", query: phrase }),
        );
        const called = new URL(String(spy.mock.calls[0]![0]));
        expect(called.searchParams.get("bailar")).toBe("1");
        expect(webhookCalls(spy)).toHaveLength(0);
      },
    );
  });

  it("asking for a story does not add bailar", async () => {
    await withFetch(
      async () => new Response(JSON.stringify({ url: AUDIO, token: "" }), { status: 200 }),
      async (spy) => {
        const res = await postPath(
          "/alexa-groki",
          grokiEnvelope({ intentName: "GrokiCuentoIntent", query: "pon un cuento" }),
        );
        expect(res.status).toBe(200);
        const called = new URL(String(spy.mock.calls[0]![0]));
        expect(called.searchParams.get("bailar")).toBeNull();
        expect(webhookCalls(spy)).toHaveLength(0);
        expect(
          spy.mock.calls.some((call) => String(call[0]).includes("/alexa/cuento")),
        ).toBe(false);
      },
    );
  });

  it("rejects a foreign-origin audio URL", async () => {
    await withFetch(
      async () =>
        new Response(JSON.stringify({ url: "https://evil.example/track.mp3" }), { status: 200 }),
      async () => {
        const res = await postPath(
          "/alexa-groki",
          grokiEnvelope({ intentName: "GrokiJukeboxIntent", query: "pon la música" }),
        );
        expect(speechText(await res.json())).toBe(SPEECH.audioRejected);
      },
    );
  });

  it("resume does not add bailar", async () => {
    await withFetch(
      async () => new Response(JSON.stringify({ url: AUDIO, token: "" }), { status: 200 }),
      async (spy) => {
        const res = await postPath(
          "/alexa-groki",
          grokiEnvelope({
            intentName: "AMAZON.ResumeIntent",
            audioToken: AUDIO,
            audioOffset: 1200,
          }),
        );
        const json = (await res.json()) as {
          response: {
            directives?: Array<{ audioItem?: { stream?: { url?: string; offsetInMilliseconds?: number } } }>;
          };
        };
        expect(json.response.directives?.[0]?.audioItem?.stream).toMatchObject({
          url: AUDIO,
          offsetInMilliseconds: 1200,
        });
        expect(spy).not.toHaveBeenCalled();
      },
    );
  });

  it("PlayRobotAudioIntent on /alexa still does not add bailar", async () => {
    await withFetch(
      async () => new Response(JSON.stringify({ url: AUDIO, token: "track-1" }), { status: 200 }),
      async (spy) => {
        const envelope = loadFixture("play-robot-audio.json") as {
          session: { application: { applicationId: string } };
          context: { System: { application: { applicationId: string } } };
        };
        envelope.session.application.applicationId = BOTS_SKILL_ID;
        envelope.context.System.application.applicationId = BOTS_SKILL_ID;
        await postPath("/alexa", envelope);
        const called = new URL(String(spy.mock.calls[0]![0]));
        expect(called.searchParams.get("bailar")).toBeNull();
      },
    );
  });
});

const CONTROL_CASES: Array<{
  phraseFor: (name: string) => string;
  accion: string;
  extra?: Record<string, string>;
}> = [
  { phraseFor: (name) => `dile a ${name} que salude`, accion: "saludar" },
  { phraseFor: (name) => `que ${name} salude`, accion: "saludar" },
  { phraseFor: (name) => `dile a ${name} que baile`, accion: "bailar" },
  { phraseFor: (name) => `dile a ${name} que se siente`, accion: "sentarse" },
  { phraseFor: () => "que se siente", accion: "sentarse" },
  { phraseFor: (name) => `dile a ${name} que saque una foto`, accion: "foto" },
  {
    phraseFor: (name) => `dile a ${name} que ponga cara feliz`,
    accion: "cara",
    extra: { emocion: "happy" },
  },
  { phraseFor: (name) => `${name} a dormir`, accion: "dormir" },
  { phraseFor: (name) => `buenos días ${name}`, accion: "despertar" },
  { phraseFor: (name) => `despierta a ${name}`, accion: "despertar" },
  { phraseFor: () => "modo misión", accion: "mision" },
  { phraseFor: () => "misión espía", accion: "mision" },
  { phraseFor: () => "hora de dormir", accion: "dormir" },
  { phraseFor: () => "rutina de despertar", accion: "despertar" },
];

describe("Groki POST /alexa/accion", () => {
  it.each(
    GROKI_NAME_VARIANTS.flatMap((name) =>
      CONTROL_CASES.map((item) => ({
        name,
        phrase: item.phraseFor(name),
        accion: item.accion,
        extra: item.extra,
      })),
    ),
  )("$phrase posts $accion for name $name", async ({ phrase, accion, extra }) => {
    await withFetch(
      async () =>
        new Response(JSON.stringify(accionOk(accion, extra?.emocion)), { status: 200 }),
      async (spy) => {
        const res = await postPath(
          "/alexa-groki",
          grokiEnvelope({ intentName: "GrokiCaptureIntent", query: phrase }),
        );
        expect(res.status).toBe(200);
        expect(spy).toHaveBeenCalled();
        const accionCall = spy.mock.calls.find((call) =>
          String(call[0]).includes("/alexa/accion"),
        );
        expect(accionCall).toBeTruthy();
        expect(String(accionCall![0])).toBe("https://bridge.example/alexa/accion");
        const init = accionCall![1] as RequestInit;
        expect(init.method).toBe("POST");
        expect(init.redirect).toBe("error");
        const headers = init.headers as Record<string, string>;
        expect(headers.Authorization).toBe("Bearer bridge-token");
        expect(headers["CF-Access-Client-Id"]).toBe("cf-id");
        expect(headers["CF-Access-Client-Secret"]).toBe("cf-secret");
        expect(headers["Content-Type"]).toBe("application/json");
        expect(headers.Accept).toBe("application/json");
        const body = JSON.parse(String(init.body)) as Record<string, string>;
        expect(body).toEqual(extra ? { accion, ...extra } : { accion });
        expect(webhookCalls(spy)).toHaveLength(0);
      },
    );
  });

  it("bare buenos días on /alexa-groki posts despertar", async () => {
    await withFetch(
      async () => new Response(JSON.stringify(accionOk("despertar")), { status: 200 }),
      async (spy) => {
        const res = await postPath(
          "/alexa-groki",
          grokiEnvelope({ intentName: "GrokiCaptureIntent", query: "buenos días" }),
        );
        expect(res.status).toBe(200);
        const body = JSON.parse(String((spy.mock.calls[0]![1] as RequestInit).body));
        expect(body).toEqual({ accion: "despertar" });
        expect(webhookCalls(spy)).toHaveLength(0);
      },
    );
  });

  it("bare buenos días on /alexa still wakes Chief", async () => {
    await withFetch(async () => new Response("{}", { status: 200 }), async (spy) => {
      const envelope = loadFixture("ask-intent.json") as {
        session: { application: { applicationId: string } };
        context: { System: { application: { applicationId: string } } };
        request: { intent: { slots: { query: { value?: string } } } };
      };
      envelope.session.application.applicationId = BOTS_SKILL_ID;
      envelope.context.System.application.applicationId = BOTS_SKILL_ID;
      envelope.request.intent.slots.query.value = "buenos días";
      const res = await postPath("/alexa", envelope);
      expect(speechText(await res.json())).toBe("Listo, Chief ya está en eso.");
      expect(String(spy.mock.calls[0]![0])).toBe(WEBHOOK);
    });
  });
});

describe("Groki faces", () => {
  const spokenFaces: Array<[string, string]> = [
    ["neutral", "neutral"],
    ["feliz", "happy"],
    ["contento", "happy"],
    ["triste", "sad"],
    ["enojado", "angry"],
    ["sorprendido", "surprised"],
    ["pensando", "thinking"],
    ["guiño", "winking"],
    ["cool", "cool"],
    ["riendo", "laughing"],
    ["amor", "loving"],
    ["cariñoso", "loving"],
    ["llorando", "crying"],
    ["confundido", "confused"],
    ["vergüenza", "embarrassed"],
    ["avergonzado", "embarrassed"],
    ["sueño", "sleepy"],
    ["dormido", "sleepy"],
    ["seguro", "confident"],
    ["rico", "delicious"],
    ["beso", "kiss"],
    ["relajado", "relaxed"],
    ["susto", "shocked"],
    ["asustado", "shocked"],
    ["tonto", "silly"],
    ["gracioso", "silly"],
  ];

  it.each(spokenFaces)("translates cara %s to %s", async (spoken, emocion) => {
    expect(emocionFromSpanish(spoken)).toBe(emocion);
    expect(EMOCIONES).toContain(emocion);
    await withFetch(
      async () =>
        new Response(JSON.stringify(accionOk("cara", emocion)), { status: 200 }),
      async (spy) => {
        await postPath(
          "/alexa-groki",
          grokiEnvelope({
            intentName: "GrokiCaraIntent",
            cara: spoken,
            query: `dile a Groki que ponga cara ${spoken}`,
          }),
        );
        const body = JSON.parse(String((spy.mock.calls[0]![1] as RequestInit).body));
        expect(body).toEqual({ accion: "cara", emocion });
        expect(webhookCalls(spy)).toHaveLength(0);
      },
    );
  });

  it("unknown face asks which face and does not call the bridge", async () => {
    await withFetch(async () => new Response("{}", { status: 200 }), async (spy) => {
      const res = await postPath(
        "/alexa-groki",
        grokiEnvelope({
          intentName: "GrokiCaptureIntent",
          query: "dile a Groki que ponga cara de pizza",
        }),
      );
      expect(speechText(await res.json())).toBe(GROKI_SPEECH.askFace);
      expect(spy).not.toHaveBeenCalled();
    });
  });
});

describe("Groki SSML and error speech", () => {
  it("dormir and mision return valid SSML outputSpeech", async () => {
    for (const [phrase, accion] of [
      ["hora de dormir", "dormir"],
      ["modo misión", "mision"],
    ] as const) {
      await withFetch(
        async () => new Response(JSON.stringify(accionOk(accion)), { status: 200 }),
        async () => {
          const res = await postPath(
            "/alexa-groki",
            grokiEnvelope({ intentName: "GrokiCaptureIntent", query: phrase }),
          );
          const json = (await res.json()) as {
            response: { outputSpeech?: { type?: string; ssml?: string } };
          };
          expect(json.response.outputSpeech?.type).toBe("SSML");
          expect(json.response.outputSpeech?.ssml).toMatch(/^<speak>[\s\S]+<\/speak>$/);
        },
      );
    }
  });

  it("503 robot_unavailable says Groki is not connected", async () => {
    await withFetch(
      async () =>
        new Response(JSON.stringify({ ok: false, error: "robot_unavailable" }), {
          status: 503,
        }),
      async (spy) => {
        const res = await postPath(
          "/alexa-groki",
          grokiEnvelope({ intentName: "GrokiCaptureIntent", query: "dile a Groki que salude" }),
        );
        expect(speechText(await res.json())).toBe(GROKI_SPEECH.robotUnavailable);
        expect(webhookCalls(spy)).toHaveLength(0);
      },
    );
  });

  it("unconfigured bridge says it could not talk to Groki and never wakes a bot", async () => {
    await withFetch(async () => new Response("{}", { status: 200 }), async (spy) => {
      const res = await postPath(
        "/alexa-groki",
        grokiEnvelope({ intentName: "GrokiCaptureIntent", query: "dile a Groki que salude" }),
        testConfig({ ROBOT_BRIDGE_URL: undefined }),
      );
      expect(speechText(await res.json())).toBe(GROKI_SPEECH.bridgeFailed);
      expect(spy).not.toHaveBeenCalled();
    });
  });

  it("bridge error, timeout, or off-contract body says it could not talk to Groki", async () => {
    await withFetch(async () => new Response("nope", { status: 500 }), async (spy) => {
      const res = await postPath(
        "/alexa-groki",
        grokiEnvelope({ intentName: "GrokiCaptureIntent", query: "dile a Groki que baile" }),
      );
      expect(speechText(await res.json())).toBe(GROKI_SPEECH.bridgeFailed);
      expect(webhookCalls(spy)).toHaveLength(0);
    });

    await withFetch(async () => {
      const err = new Error("aborted");
      err.name = "AbortError";
      throw err;
    }, async (spy) => {
      const res = await postPath(
        "/alexa-groki",
        grokiEnvelope({ intentName: "GrokiCaptureIntent", query: "dile a Groki que baile" }),
      );
      expect(speechText(await res.json())).toBe(GROKI_SPEECH.bridgeFailed);
      expect(webhookCalls(spy)).toHaveLength(0);
    });

    await withFetch(
      async () => new Response(JSON.stringify({ ok: true, accion: "foto" }), { status: 200 }),
      async (spy) => {
        const res = await postPath(
          "/alexa-groki",
          grokiEnvelope({ intentName: "GrokiCaptureIntent", query: "dile a Groki que baile" }),
        );
        expect(speechText(await res.json())).toBe(GROKI_SPEECH.bridgeFailed);
        expect(webhookCalls(spy)).toHaveLength(0);
      },
    );
  });

  it("unrecognized Groki phrase gets short Groki help and never wakes a bot", async () => {
    await withFetch(async () => new Response("{}", { status: 200 }), async (spy) => {
      const res = await postPath(
        "/alexa-groki",
        grokiEnvelope({
          intentName: "GrokiCaptureIntent",
          query: "qué hay para hoy",
        }),
      );
      expect(speechText(await res.json())).toBe(GROKI_SPEECH.unrecognized);
      expect(spy).not.toHaveBeenCalled();
    });
  });

  it("no /alexa-groki request calls a bot webhook even as fallback", async () => {
    await withFetch(async () => new Response("{}", { status: 200 }), async (spy) => {
      for (const query of [
        "dile a Chief qué hay para hoy",
        "que Linxis: revisa el radar",
        "hola",
      ]) {
        await postPath(
          "/alexa-groki",
          grokiEnvelope({ intentName: "GrokiCaptureIntent", query }),
        );
      }
      expect(webhookCalls(spy)).toHaveLength(0);
    });
  });
});

function pedidoOk(tipo: "aviso" | "pedido", estado: "aceptado" | "bloqueado") {
  return { ok: true, tipo, estado };
}

describe("Groki POST /alexa/pedido", () => {
  it("GrokiAvisoIntent posts tipo aviso and speaks the accepted ack", async () => {
    await withFetch(
      async () => new Response(JSON.stringify(pedidoOk("aviso", "aceptado")), { status: 200 }),
      async (spy) => {
        const res = await postPath(
          "/alexa-groki",
          grokiEnvelope({
            intentName: "GrokiAvisoIntent",
            aviso: "la cena está lista",
          }),
        );
        expect(res.status).toBe(200);
        expect(speechText(await res.json())).toBe("Listo, se lo paso a Groki.");
        const call = spy.mock.calls.find((item) =>
          String(item[0]).includes("/alexa/pedido"),
        );
        expect(call).toBeTruthy();
        expect(String(call![0])).toBe("https://bridge.example/alexa/pedido");
        const init = call![1] as RequestInit;
        expect(init.method).toBe("POST");
        expect(init.redirect).toBe("error");
        const headers = init.headers as Record<string, string>;
        expect(headers.Authorization).toBe("Bearer bridge-token");
        expect(headers["CF-Access-Client-Id"]).toBe("cf-id");
        expect(headers["CF-Access-Client-Secret"]).toBe("cf-secret");
        expect(headers["Content-Type"]).toBe("application/json");
        expect(headers.Accept).toBe("application/json");
        expect(JSON.parse(String(init.body))).toEqual({
          tipo: "aviso",
          texto: "la cena está lista",
        });
        expect(webhookCalls(spy)).toHaveLength(0);
      },
    );
  });

  it("GrokiPedidoIntent posts tipo pedido and speaks the accepted ack", async () => {
    await withFetch(
      async () => new Response(JSON.stringify(pedidoOk("pedido", "aceptado")), { status: 200 }),
      async (spy) => {
        const res = await postPath(
          "/alexa-groki",
          grokiEnvelope({
            intentName: "GrokiPedidoIntent",
            pedido: "cuéntame un chiste",
          }),
        );
        expect(speechText(await res.json())).toBe("Listo, se lo paso a Groki.");
        const body = JSON.parse(String((spy.mock.calls[0]![1] as RequestInit).body));
        expect(body).toEqual({ tipo: "pedido", texto: "cuéntame un chiste" });
        expect(webhookCalls(spy)).toHaveLength(0);
      },
    );
  });

  it.each([
    ["aviso", "bloqueado", "Eso no se puede pedir por Alexa."],
    ["pedido", "bloqueado", "Eso no se puede pedir por Alexa."],
  ] as const)("%s %s maps to the blocked speech", async (tipo, estado, speech) => {
    await withFetch(
      async () => new Response(JSON.stringify(pedidoOk(tipo, estado)), { status: 200 }),
      async (spy) => {
        const res = await postPath(
          "/alexa-groki",
          grokiEnvelope(
            tipo === "aviso"
              ? { intentName: "GrokiAvisoIntent", aviso: "hola" }
              : { intentName: "GrokiPedidoIntent", pedido: "hola" },
          ),
        );
        expect(speechText(await res.json())).toBe(speech);
        expect(webhookCalls(spy)).toHaveLength(0);
      },
    );
  });

  it("429 rate_limited asks to retry later", async () => {
    await withFetch(
      async () =>
        new Response(JSON.stringify({ ok: false, error: "rate_limited" }), { status: 429 }),
      async (spy) => {
        const res = await postPath(
          "/alexa-groki",
          grokiEnvelope({ intentName: "GrokiPedidoIntent", pedido: "qué hora es" }),
        );
        expect(speechText(await res.json())).toBe(
          "Groki recibió muchos pedidos seguidos. Prueba en un momento.",
        );
        expect(webhookCalls(spy)).toHaveLength(0);
      },
    );
  });

  it("503 robot_unavailable says Groki is not connected", async () => {
    await withFetch(
      async () =>
        new Response(JSON.stringify({ ok: false, error: "robot_unavailable" }), {
          status: 503,
        }),
      async (spy) => {
        const res = await postPath(
          "/alexa-groki",
          grokiEnvelope({ intentName: "GrokiAvisoIntent", aviso: "ven un momento" }),
        );
        expect(speechText(await res.json())).toBe(GROKI_SPEECH.robotUnavailable);
        expect(webhookCalls(spy)).toHaveLength(0);
      },
    );
  });

  it("bridge error, timeout, missing config, or off-contract body says it could not talk to Groki", async () => {
    await withFetch(async () => new Response("nope", { status: 500 }), async (spy) => {
      const res = await postPath(
        "/alexa-groki",
        grokiEnvelope({ intentName: "GrokiPedidoIntent", pedido: "qué hora es" }),
      );
      expect(speechText(await res.json())).toBe(GROKI_SPEECH.bridgeFailed);
      expect(webhookCalls(spy)).toHaveLength(0);
    });

    await withFetch(async () => {
      const err = new Error("aborted");
      err.name = "AbortError";
      throw err;
    }, async (spy) => {
      const res = await postPath(
        "/alexa-groki",
        grokiEnvelope({ intentName: "GrokiAvisoIntent", aviso: "ven" }),
      );
      expect(speechText(await res.json())).toBe(GROKI_SPEECH.bridgeFailed);
      expect(webhookCalls(spy)).toHaveLength(0);
    });

    await withFetch(async () => new Response("{}", { status: 200 }), async (spy) => {
      const res = await postPath(
        "/alexa-groki",
        grokiEnvelope({ intentName: "GrokiPedidoIntent", pedido: "qué hora es" }),
        testConfig({ ROBOT_BRIDGE_URL: undefined }),
      );
      expect(speechText(await res.json())).toBe(GROKI_SPEECH.bridgeFailed);
      expect(spy).not.toHaveBeenCalled();
    });

    await withFetch(
      async () =>
        new Response(JSON.stringify({ ok: true, tipo: "aviso", estado: "aceptado" }), {
          status: 200,
        }),
      async (spy) => {
        const res = await postPath(
          "/alexa-groki",
          grokiEnvelope({ intentName: "GrokiPedidoIntent", pedido: "qué hora es" }),
        );
        expect(speechText(await res.json())).toBe(GROKI_SPEECH.bridgeFailed);
        expect(webhookCalls(spy)).toHaveLength(0);
      },
    );
  });

  it("empty aviso or pedido asks to repeat and does not call the bridge", async () => {
    await withFetch(async () => new Response("{}", { status: 200 }), async (spy) => {
      const aviso = await postPath(
        "/alexa-groki",
        grokiEnvelope({ intentName: "GrokiAvisoIntent", aviso: "   " }),
      );
      expect(speechText(await aviso.json())).toBe(GROKI_SPEECH.repeatAviso);
      const pedido = await postPath(
        "/alexa-groki",
        grokiEnvelope({ intentName: "GrokiPedidoIntent" }),
      );
      expect(speechText(await pedido.json())).toBe(GROKI_SPEECH.repeatPedido);
      expect(spy).not.toHaveBeenCalled();
    });
  });

  it("text longer than 240 characters is rejected without calling the bridge", async () => {
    await withFetch(async () => new Response("{}", { status: 200 }), async (spy) => {
      const res = await postPath(
        "/alexa-groki",
        grokiEnvelope({
          intentName: "GrokiPedidoIntent",
          pedido: "a".repeat(241),
        }),
      );
      expect(speechText(await res.json())).toBe(GROKI_SPEECH.pedidoTooLong);
      expect(spy).not.toHaveBeenCalled();
    });
  });

  it("trims texto and accepts 240 characters", async () => {
    await withFetch(
      async () => new Response(JSON.stringify(pedidoOk("aviso", "aceptado")), { status: 200 }),
      async (spy) => {
        const texto = `  ${"b".repeat(240)}  `;
        const res = await postPath(
          "/alexa-groki",
          grokiEnvelope({ intentName: "GrokiAvisoIntent", aviso: texto }),
        );
        expect(speechText(await res.json())).toBe("Listo, se lo paso a Groki.");
        expect(JSON.parse(String((spy.mock.calls[0]![1] as RequestInit).body))).toEqual({
          tipo: "aviso",
          texto: "b".repeat(240),
        });
      },
    );
  });

  it("GrokiCaptureIntent still reads the SearchQuery slot", async () => {
    await withFetch(
      async () => new Response(JSON.stringify(accionOk("saludar")), { status: 200 }),
      async (spy) => {
        const res = await postPath(
          "/alexa-groki",
          grokiEnvelope({
            intentName: "GrokiCaptureIntent",
            SearchQuery: "dile a Groki que salude",
          }),
        );
        expect(res.status).toBe(200);
        expect(String(spy.mock.calls[0]![0])).toBe("https://bridge.example/alexa/accion");
        expect(webhookCalls(spy)).toHaveLength(0);
      },
    );
  });
});

describe("parseGrokiCommand", () => {
  it("accepts robot name variants without caring about case or accents", () => {
    expect(parseGrokiCommand("Dile a GROKY que salude")).toMatchObject({
      kind: "accion",
      accion: "saludar",
    });
    expect(parseGrokiCommand("que el robot salude")).toMatchObject({
      kind: "accion",
      accion: "saludar",
    });
    expect(parseGrokiCommand("buenos días")).toMatchObject({
      kind: "accion",
      accion: "despertar",
    });
  });
});

describe("CAL-1323 characterization", () => {
  it.each([
    "pon una canción de Groki",
    "pon una canción de shakira",
    "poner una cancion de el robot",
  ])("%s is a jukebox request", (phrase) => {
    expect(parseGrokiCommand(phrase)).toMatchObject({ kind: "jukebox" });
  });

  it.each([
    "hora de dormir",
    "groki a dormir",
    "vamos groki a dormir",
    "el robot a dormir ahora",
  ])("%s is a sleep command", (phrase) => {
    expect(parseGrokiCommand(phrase)).toMatchObject({
      kind: "accion",
      accion: "dormir",
    });
  });

  it("AudioPlayer playback events on /alexa-groki return 200 with an empty Alexa body", async () => {
    const types = [
      "AudioPlayer.PlaybackStarted",
      "AudioPlayer.PlaybackFinished",
      "AudioPlayer.PlaybackStopped",
      "AudioPlayer.PlaybackNearlyFinished",
      "AudioPlayer.PlaybackFailed",
    ];
    for (const type of types) {
      const res = await postPath(
        "/alexa-groki",
        grokiEnvelope({ type }),
      );
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ version: "1.0", response: {} });
    }
  });

  it("jukebox play closes the session with AudioPlayer.Play", async () => {
    await withFetch(
      async () => new Response(JSON.stringify({ url: AUDIO, token: "" }), { status: 200 }),
      async () => {
        const res = await postPath(
          "/alexa-groki",
          grokiEnvelope({ intentName: "GrokiJukeboxIntent", query: "pon la música" }),
        );
        const json = (await res.json()) as {
          response: {
            shouldEndSession?: boolean;
            directives?: Array<{ type: string; playBehavior?: string }>;
          };
        };
        expect(json.response.shouldEndSession).toBe(true);
        expect(json.response.directives?.[0]).toMatchObject({
          type: "AudioPlayer.Play",
          playBehavior: "REPLACE_ALL",
        });
      },
    );
  });

  it("Pause, Stop, and Cancel with nothing open return AudioPlayer.Stop", async () => {
    for (const name of ["AMAZON.PauseIntent", "AMAZON.StopIntent", "AMAZON.CancelIntent"]) {
      const res = await postPath(
        "/alexa-groki",
        grokiEnvelope({ intentName: name }),
      );
      const json = (await res.json()) as {
        response: { shouldEndSession?: boolean; directives?: Array<{ type: string }> };
      };
      expect(json.response.shouldEndSession).toBe(true);
      expect(json.response.directives).toEqual([{ type: "AudioPlayer.Stop" }]);
    }
  });

  it("Resume with nothing open and no audio token speaks the resume failure", async () => {
    const res = await postPath(
      "/alexa-groki",
      grokiEnvelope({ intentName: "AMAZON.ResumeIntent" }),
    );
    expect(speechText(await res.json())).toBe(SPEECH.resumeFailed);
  });

  it("action and face errors speak the same bridge phrases", async () => {
    await withFetch(
      async () =>
        new Response(JSON.stringify({ ok: false, error: "robot_unavailable" }), {
          status: 503,
        }),
      async () => {
        const accion = await postPath(
          "/alexa-groki",
          grokiEnvelope({ intentName: "GrokiSaludarIntent" }),
        );
        const cara = await postPath(
          "/alexa-groki",
          grokiEnvelope({ intentName: "GrokiCaraIntent", cara: "feliz" }),
        );
        expect(speechText(await accion.json())).toBe(GROKI_SPEECH.robotUnavailable);
        expect(speechText(await cara.json())).toBe(GROKI_SPEECH.robotUnavailable);
      },
    );

    await withFetch(async () => new Response("nope", { status: 500 }), async () => {
      const accion = await postPath(
        "/alexa-groki",
        grokiEnvelope({ intentName: "GrokiSaludarIntent" }),
      );
      const cara = await postPath(
        "/alexa-groki",
        grokiEnvelope({ intentName: "GrokiCaraIntent", cara: "feliz" }),
      );
      expect(speechText(await accion.json())).toBe(GROKI_SPEECH.bridgeFailed);
      expect(speechText(await cara.json())).toBe(GROKI_SPEECH.bridgeFailed);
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

  it("canciones GET sends bailar=1 only when asked, with the same access headers", async () => {
    await withFetch(
      async () => new Response(JSON.stringify({ url: AUDIO, token: "" }), { status: 200 }),
      async (spy) => {
        await fetchGrokiCanciones(bridge, "hola", true, 6000);
        await fetchGrokiCanciones(bridge, "hola", false, 6000);
        const withDance = new URL(String(spy.mock.calls[0]![0]));
        const withoutDance = new URL(String(spy.mock.calls[1]![0]));
        expect(withDance.searchParams.get("bailar")).toBe("1");
        expect(withoutDance.searchParams.get("bailar")).toBeNull();
        const headers = (spy.mock.calls[0]![1] as RequestInit).headers as Record<string, string>;
        expect(headers).toEqual({
          Accept: "application/json",
          Authorization: "Bearer bridge-token",
          "CF-Access-Client-Id": "cf-id",
          "CF-Access-Client-Secret": "cf-secret",
        });
      },
    );
  });

  it("Groki resume waits at most 7000 ms when the configured timeout is higher", async () => {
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
      const pending = postPath(
        "/alexa-groki",
        grokiEnvelope({ intentName: "AMAZON.ResumeIntent" }),
        testConfig({ COS_WEBHOOK_TIMEOUT_MS: "8000" }),
      );
      await vi.advanceTimersByTimeAsync(6999);
      expect(spy).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1);
      const res = await pending;
      expect(speechText(await res.json())).toBe(SPEECH.resumeFailed);
    } finally {
      globalThis.fetch = original;
      vi.useRealTimers();
    }
  });

  it("accion POST maps 429, 503, other errors, and invalid payloads", async () => {
    const cases: Array<{ status: number; body: unknown; reason: string }> = [
      { status: 429, body: { ok: false, error: "rate_limited" }, reason: "failed" },
      { status: 503, body: { ok: false, error: "robot_unavailable" }, reason: "unavailable" },
      { status: 503, body: { ok: false, error: "busy" }, reason: "failed" },
      { status: 500, body: { ok: false }, reason: "failed" },
      { status: 200, body: { ok: true, accion: "bailar" }, reason: "failed" },
    ];
    for (const item of cases) {
      const result = await postGrokiAccion(
        bridge,
        { accion: "saludar" },
        6000,
        async () => new Response(JSON.stringify(item.body), { status: item.status }),
      );
      expect(result).toEqual({ ok: false, reason: item.reason });
    }
  });

  it("pedido POST maps 429, 503, other errors, and invalid payloads", async () => {
    const cases: Array<{ status: number; body: unknown; reason: string }> = [
      { status: 429, body: { ok: false, error: "rate_limited" }, reason: "rate_limited" },
      { status: 503, body: { ok: false, error: "robot_unavailable" }, reason: "unavailable" },
      { status: 503, body: { ok: false, error: "busy" }, reason: "failed" },
      { status: 500, body: { ok: false }, reason: "failed" },
      { status: 200, body: { ok: true, tipo: "aviso", estado: "aceptado" }, reason: "failed" },
    ];
    for (const item of cases) {
      const result = await postGrokiPedido(
        bridge,
        { tipo: "pedido", texto: "hola" },
        6000,
        async () => new Response(JSON.stringify(item.body), { status: item.status }),
      );
      expect(result).toEqual({ ok: false, reason: item.reason });
    }
  });
});

describe("CAL-1327 saved pause lookup", () => {
  const DEVICE = "amzn1.ask.device.test-device";
  const PAUSA_URL = "https://bridge.example/alexa/pausa";

  it("missing deviceId leaves Resume, Stop, and Cancel as they are with nothing open", async () => {
    await withFetch(
      async () => new Response(JSON.stringify({ ok: true, pausa: null }), { status: 200 }),
      async (spy) => {
        const resume = await postPath(
          "/alexa-groki",
          grokiEnvelope({ intentName: "AMAZON.ResumeIntent" }),
        );
        expect(speechText(await resume.json())).toBe(SPEECH.resumeFailed);
        const stop = await postPath(
          "/alexa-groki",
          grokiEnvelope({ intentName: "AMAZON.StopIntent" }),
        );
        const stopJson = (await stop.json()) as {
          response: { directives?: Array<{ type: string }> };
        };
        expect(stopJson.response.directives).toEqual([{ type: "AudioPlayer.Stop" }]);
        expect(spy.mock.calls.some((call) => String(call[0]) === PAUSA_URL)).toBe(
          false,
        );
      },
    );
  });

  it("a failed pause read leaves Resume as it is with nothing open", async () => {
    await withFetch(
      async (input) => {
        if (String(input) === PAUSA_URL) {
          return new Response("nope", { status: 500 });
        }
        return new Response("{}", { status: 200 });
      },
      async () => {
        const resume = await postPath(
          "/alexa-groki",
          grokiEnvelope({
            intentName: "AMAZON.ResumeIntent",
            deviceId: DEVICE,
          }),
        );
        expect(speechText(await resume.json())).toBe(SPEECH.resumeFailed);
      },
    );
  });

  it("LaunchRequest does not resume a saved pause", async () => {
    await withFetch(
      async (input) => {
        if (String(input) === PAUSA_URL) {
          return new Response(
            JSON.stringify({
              ok: true,
              pausa: {
                tipo: "juego",
                juego: "trivia",
                turno: 0,
                puntaje: 0,
                pista: "0",
              },
            }),
            { status: 200 },
          );
        }
        return new Response("{}", { status: 200 });
      },
      async (spy) => {
        const res = await postPath(
          "/alexa-groki",
          grokiEnvelope({ type: "LaunchRequest", deviceId: DEVICE }),
        );
        expect(speechText(await res.json())).toBe(GROKI_SPEECH.welcome);
        expect(spy.mock.calls.some((call) => String(call[0]) === PAUSA_URL)).toBe(
          false,
        );
      },
    );
  });

  it("the four intents with deviceId and pausa null keep the nothing-open replies", async () => {
    await withFetch(
      async (input) => {
        if (String(input) === PAUSA_URL) {
          return new Response(JSON.stringify({ ok: true, pausa: null }), {
            status: 200,
          });
        }
        return new Response("{}", { status: 200 });
      },
      async () => {
        for (const intentName of [
          "AMAZON.PauseIntent",
          "AMAZON.StopIntent",
          "AMAZON.CancelIntent",
        ]) {
          const res = await postPath(
            "/alexa-groki",
            grokiEnvelope({ intentName, deviceId: DEVICE }),
          );
          const json = (await res.json()) as {
            response: { directives?: Array<{ type: string }> };
          };
          expect(json.response.directives).toEqual([{ type: "AudioPlayer.Stop" }]);
        }
        const resume = await postPath(
          "/alexa-groki",
          grokiEnvelope({
            intentName: "AMAZON.ResumeIntent",
            deviceId: DEVICE,
          }),
        );
        expect(speechText(await resume.json())).toBe(SPEECH.resumeFailed);
      },
    );
  });

  it("Stop and Cancel when the pause read fails still stop playback", async () => {
    await withFetch(
      async (input) => {
        if (String(input) === PAUSA_URL) {
          return new Response("nope", { status: 500 });
        }
        return new Response("{}", { status: 200 });
      },
      async () => {
        for (const intentName of ["AMAZON.StopIntent", "AMAZON.CancelIntent"]) {
          const res = await postPath(
            "/alexa-groki",
            grokiEnvelope({ intentName, deviceId: DEVICE }),
          );
          const json = (await res.json()) as {
            response: { directives?: Array<{ type: string }> };
          };
          expect(json.response.directives).toEqual([{ type: "AudioPlayer.Stop" }]);
        }
      },
    );
  });

  it("Pause on a saved pause says En pausa and leaves the pause", async () => {
    const saved = {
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
          if (body.accion === "leer") {
            return new Response(JSON.stringify({ ok: true, pausa: saved }), {
              status: 200,
            });
          }
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }
        return new Response("{}", { status: 200 });
      },
      async (spy) => {
        const res = await postPath(
          "/alexa-groki",
          grokiEnvelope({
            intentName: "AMAZON.PauseIntent",
            deviceId: DEVICE,
          }),
        );
        expect(speechText(await res.json())).toBe("En pausa.");
        expect(
          spy.mock.calls.some((call) => {
            if (String(call[0]) !== PAUSA_URL) return false;
            const body = JSON.parse(String((call[1] as RequestInit).body)) as {
              accion: string;
            };
            return body.accion === "borrar";
          }),
        ).toBe(false);
      },
    );
  });

  it("new audio deletes the saved pause, and a failed delete still plays", async () => {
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
            return new Response("nope", { status: 500 });
          }
          return new Response(JSON.stringify({ ok: true, pausa: saved }), {
            status: 200,
          });
        }
        return new Response(JSON.stringify({ url: AUDIO, token: "" }), {
          status: 200,
        });
      },
      async () => {
        const res = await postPath(
          "/alexa-groki",
          grokiEnvelope({
            intentName: "GrokiJukeboxIntent",
            query: "pon la música",
            deviceId: DEVICE,
          }),
        );
        const json = (await res.json()) as {
          response: { directives?: Array<{ type: string }> };
        };
        expect(json.response.directives?.[0]?.type).toBe("AudioPlayer.Play");
      },
    );

    saved = {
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
            saved = null;
            return new Response(JSON.stringify({ ok: true }), { status: 200 });
          }
          return new Response(JSON.stringify({ ok: true, pausa: saved }), {
            status: 200,
          });
        }
        return new Response(JSON.stringify({ url: AUDIO, token: "" }), {
          status: 200,
        });
      },
      async () => {
        await postPath(
          "/alexa-groki",
          grokiEnvelope({
            intentName: "GrokiJukeboxIntent",
            query: "pon la música",
            deviceId: DEVICE,
          }),
        );
        expect(saved).toBeNull();
      },
    );
  });

  it("an AudioPlayer event does not delete a saved pause", async () => {
    await withFetch(
      async (input) => {
        if (String(input) === PAUSA_URL) {
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }
        return new Response("{}", { status: 200 });
      },
      async (spy) => {
        await postPath(
          "/alexa-groki",
          grokiEnvelope({
            type: "AudioPlayer.PlaybackStarted",
            deviceId: DEVICE,
          }),
        );
        expect(spy.mock.calls.some((call) => String(call[0]) === PAUSA_URL)).toBe(
          false,
        );
      },
    );
  });

  it("a state other than abierta deletes the pause and continues with audio", async () => {
    let deleted = false;
    await withFetch(
      async (input, init) => {
        if (String(input) === PAUSA_URL) {
          const body = JSON.parse(String(init?.body)) as { accion: string };
          if (body.accion === "leer") {
            return new Response(
              JSON.stringify({
                ok: true,
                pausa: { tipo: "actividad", espera: "respuesta" },
              }),
              { status: 200 },
            );
          }
          if (body.accion === "borrar") {
            deleted = true;
            return new Response(JSON.stringify({ ok: true }), { status: 200 });
          }
        }
        if (String(input).includes("/alexa/actividad")) {
          return new Response(
            JSON.stringify({
              ok: true,
              estado: "terminada",
              decir: "La actividad terminó.",
            }),
            { status: 200 },
          );
        }
        return new Response(JSON.stringify({ url: AUDIO, token: "" }), {
          status: 200,
        });
      },
      async () => {
        const res = await postPath(
          "/alexa-groki",
          grokiEnvelope({
            intentName: "AMAZON.ResumeIntent",
            deviceId: DEVICE,
            audioToken: AUDIO,
            audioOffset: 1200,
          }),
        );
        const json = (await res.json()) as {
          response: {
            directives?: Array<{
              type: string;
              audioItem?: { stream?: { url?: string } };
            }>;
          };
        };
        expect(deleted).toBe(true);
        expect(json.response.directives?.[0]?.type).toBe("AudioPlayer.Play");
      },
    );
  });

  it("ending a game that closes the session does not wait for the pause delete", async () => {
    let release: (() => void) | undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const pending: Promise<unknown>[] = [];
    let holdDeletes = false;
    let deleted = false;
    await withFetch(
      async (input, init) => {
        if (String(input) === PAUSA_URL) {
          const body = JSON.parse(String(init?.body)) as { accion: string };
          if (body.accion === "borrar") {
            if (holdDeletes) await held;
            deleted = true;
            return new Response(JSON.stringify({ ok: true }), { status: 200 });
          }
          return new Response(JSON.stringify({ ok: true, pausa: null }), {
            status: 200,
          });
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      },
      async () => {
        const startRes = await handleHttpRequest(
          new Request("http://127.0.0.1/alexa-groki", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(
              grokiEnvelope({
                intentName: "GrokiCaptureIntent",
                query: "juguemos trivia",
                deviceId: DEVICE,
              }),
            ),
          }),
          testConfig(),
        );
        const start = (await startRes.json()) as {
          sessionAttributes?: Record<string, unknown>;
        };
        holdDeletes = true;
        deleted = false;
        const endedPromise = handleHttpRequest(
          new Request("http://127.0.0.1/alexa-groki", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(
              grokiEnvelope({
                intentName: "GrokiCaptureIntent",
                query: "para",
                attributes: start.sessionAttributes,
                deviceId: DEVICE,
              }),
            ),
          }),
          testConfig(),
          (promise) => {
            pending.push(promise);
          },
        );
        const timedOut = await Promise.race([
          endedPromise.then(() => false),
          new Promise<boolean>((resolve) => {
            setTimeout(() => resolve(true), 400);
          }),
        ]);
        expect(timedOut).toBe(false);
        const ended = (await endedPromise) as Response;
        const json = (await ended.json()) as {
          response: { shouldEndSession?: boolean; outputSpeech?: { text?: string } };
        };
        expect(json.response.shouldEndSession).toBe(true);
        expect(speechText(json)).toMatch(/Puntaje:/);
        expect(pending).toHaveLength(1);
        expect(deleted).toBe(false);
        release?.();
        await Promise.all(pending);
        expect(deleted).toBe(true);
      },
    );
  });

  it("waitUntil lets a pause delete finish after the reply", async () => {
    let release: (() => void) | undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const pending: Promise<unknown>[] = [];
    await withFetch(
      async (input, init) => {
        if (String(input) === PAUSA_URL) {
          const body = JSON.parse(String(init?.body)) as { accion: string };
          if (body.accion === "borrar") {
            await held;
            return new Response(JSON.stringify({ ok: true }), { status: 200 });
          }
        }
        return new Response(JSON.stringify({ url: AUDIO, token: "" }), {
          status: 200,
        });
      },
      async () => {
        const res = await handleHttpRequest(
          new Request("http://127.0.0.1/alexa-groki", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(
              grokiEnvelope({
                intentName: "GrokiJukeboxIntent",
                query: "pon la música",
                deviceId: DEVICE,
              }),
            ),
          }),
          testConfig(),
          (promise) => {
            pending.push(promise);
          },
        );
        const json = (await res.json()) as {
          response: { directives?: Array<{ type: string }> };
        };
        expect(json.response.directives?.[0]?.type).toBe("AudioPlayer.Play");
        expect(pending).toHaveLength(1);
        release?.();
        await Promise.all(pending);
      },
    );
  });

  it("an audio story deletes the saved pause", async () => {
    let deleted = false;
    await withFetch(
      async (input, init) => {
        if (String(input) === PAUSA_URL) {
          const body = JSON.parse(String(init?.body)) as { accion: string };
          if (body.accion === "borrar") deleted = true;
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }
        return new Response(JSON.stringify({ url: AUDIO, token: "" }), {
          status: 200,
        });
      },
      async () => {
        const res = await postPath(
          "/alexa-groki",
          grokiEnvelope({
            intentName: "GrokiCuentoIntent",
            query: "pon un cuento",
            deviceId: DEVICE,
          }),
        );
        const json = (await res.json()) as {
          response: { directives?: Array<{ type: string }> };
        };
        expect(json.response.directives?.[0]?.type).toBe("AudioPlayer.Play");
        expect(deleted).toBe(true);
      },
    );
  });

  it("a failed delete does not change Resume, Stop, or Cancel of a saved pause", async () => {
    const saved = {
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
          if (body.accion === "leer") {
            return new Response(JSON.stringify({ ok: true, pausa: saved }), {
              status: 200,
            });
          }
          return new Response("nope", { status: 500 });
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      },
      async () => {
        const resumed = await postPath(
          "/alexa-groki",
          grokiEnvelope({
            intentName: "AMAZON.ResumeIntent",
            deviceId: DEVICE,
          }),
        );
        expect(speechText(await resumed.json())).toBe("¿Qué animal dice miau?");
        for (const intentName of ["AMAZON.StopIntent", "AMAZON.CancelIntent"]) {
          const ended = await postPath(
            "/alexa-groki",
            grokiEnvelope({ intentName, deviceId: DEVICE }),
          );
          expect(speechText(await ended.json())).toMatch(/Puntaje: 0/);
        }
      },
    );
  });

  it("Resume waits for a held delete, and Stop returns while the delete is held", async () => {
    const saved = {
      tipo: "juego",
      juego: "trivia",
      turno: 0,
      puntaje: 0,
      pista: "0",
    };
    let release: (() => void) | undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const pending: Promise<unknown>[] = [];
    await withFetch(
      async (input, init) => {
        if (String(input) === PAUSA_URL) {
          const body = JSON.parse(String(init?.body)) as { accion: string };
          if (body.accion === "leer") {
            return new Response(JSON.stringify({ ok: true, pausa: saved }), {
              status: 200,
            });
          }
          if (body.accion === "borrar") {
            await held;
            return new Response(JSON.stringify({ ok: true }), { status: 200 });
          }
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      },
      async () => {
        let resumeDone = false;
        const resumePromise = handleHttpRequest(
          new Request("http://127.0.0.1/alexa-groki", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(
              grokiEnvelope({
                intentName: "AMAZON.ResumeIntent",
                deviceId: DEVICE,
              }),
            ),
          }),
          testConfig(),
          (promise) => {
            pending.push(promise);
          },
        ).then((res) => {
          resumeDone = true;
          return res;
        });
        await new Promise((resolve) => setTimeout(resolve, 30));
        expect(resumeDone).toBe(false);
        release?.();
        const resumed = await resumePromise;
        expect(speechText(await resumed.json())).toBe("¿Qué animal dice miau?");

        release = undefined;
        const heldAgain = new Promise<void>((resolve) => {
          release = resolve;
        });
        const original = globalThis.fetch;
        globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
          if (String(input) === PAUSA_URL) {
            const body = JSON.parse(String(init?.body)) as { accion: string };
            if (body.accion === "leer") {
              return new Response(JSON.stringify({ ok: true, pausa: saved }), {
                status: 200,
              });
            }
            if (body.accion === "borrar") {
              await heldAgain;
              return new Response(JSON.stringify({ ok: true }), { status: 200 });
            }
          }
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }) as typeof fetch;
        try {
          const stopPending: Promise<unknown>[] = [];
          const stopped = await handleHttpRequest(
            new Request("http://127.0.0.1/alexa-groki", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(
                grokiEnvelope({
                  intentName: "AMAZON.StopIntent",
                  deviceId: DEVICE,
                }),
              ),
            }),
            testConfig(),
            (promise) => {
              stopPending.push(promise);
            },
          );
          expect(speechText(await stopped.json())).toMatch(/Puntaje: 0/);
          expect(stopPending).toHaveLength(1);
          release?.();
          await Promise.all(stopPending);
        } finally {
          globalThis.fetch = original;
        }
      },
    );
  });

  it("slow read, status, and audio still resume inside the request budget", async () => {
    vi.useFakeTimers();
    try {
      await withFetch(
        async (input, init) => {
          const delay = (ms: number) =>
            new Promise<void>((resolve, reject) => {
              const timer = setTimeout(resolve, ms);
              init?.signal?.addEventListener("abort", () => {
                clearTimeout(timer);
                reject(Object.assign(new Error("aborted"), { name: "AbortError" }));
              });
            });
          if (String(input) === PAUSA_URL) {
            const body = JSON.parse(String(init?.body)) as { accion: string };
            if (body.accion === "leer") {
              await delay(1000);
              return new Response(
                JSON.stringify({
                  ok: true,
                  pausa: { tipo: "actividad", espera: "respuesta" },
                }),
                { status: 200 },
              );
            }
            await delay(200);
            return new Response(JSON.stringify({ ok: true }), { status: 200 });
          }
          if (String(input).includes("/alexa/actividad")) {
            await delay(2000);
            return new Response(
              JSON.stringify({
                ok: true,
                estado: "terminada",
                decir: "La actividad terminó.",
              }),
              { status: 200 },
            );
          }
          await delay(2000);
          return new Response(JSON.stringify({ url: AUDIO, token: "" }), {
            status: 200,
          });
        },
        async () => {
          const pending = postPath(
            "/alexa-groki",
            grokiEnvelope({
              intentName: "AMAZON.ResumeIntent",
              deviceId: DEVICE,
            }),
          );
          await vi.advanceTimersByTimeAsync(6000);
          const res = await pending;
          const json = (await res.json()) as {
            response: { directives?: Array<{ type: string }> };
          };
          expect(json.response.directives?.[0]?.type).toBe("AudioPlayer.Play");
        },
      );
    } finally {
      vi.useRealTimers();
    }
  });
});
