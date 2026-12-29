import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { loadConfig } from "../src/config.js";
import { fetchBridgeAudio, isAllowedBridgeAudioUrl } from "../src/robot-audio.js";
import { routeVoiceQuery } from "../src/routing.js";
import { SPEECH, ackForBot } from "../src/speech.js";
import { wakeCos, VOICE_MODE, VOICE_POLICY } from "../src/wake.js";
import { createApp } from "../src/server.js";
import { handleHttpRequest } from "../src/http-app.js";
import {
  validateCertificateUrl,
  verifyAlexaRequest,
  verifyTimestamp,
  AlexaVerifyError,
} from "../src/verify.js";
import worker, { configFromWorkerEnv } from "../src/worker.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const fixturesDir = join(__dirname, "..", "fixtures");

function loadFixture(name: string): unknown {
  return JSON.parse(readFileSync(join(fixturesDir, name), "utf8"));
}

/** POST a raw Alexa envelope through the real Worker/Express handler. */
async function handleAlexaRequest(
  config: ReturnType<typeof loadConfig>,
  envelope: unknown,
): Promise<{ version: string; response: { outputSpeech?: { text?: string; ssml?: string; type?: string }; shouldEndSession?: boolean } }> {
  const res = await handleHttpRequest(
    new Request("http://localhost/alexa", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(envelope),
    }),
    config,
  );
  return res.json() as never;
}

function testConfig(overrides: Record<string, string | undefined> = {}) {
  return loadConfig({
    NODE_ENV: "test",
    DEV_SKIP_VERIFY: "1",
    MOCK_COS: "1",
    PORT: "43127",
    ...overrides,
  });
}

function speechText(result: {
  response: { outputSpeech?: { text?: string; ssml?: string; type?: string } };
}) {
  const speech = result.response.outputSpeech;
  if (!speech) return undefined;
  if (speech.text) return speech.text;
  if (speech.ssml) {
    return speech.ssml.replace(/^<speak>/i, "").replace(/<\/speak>$/i, "");
  }
  return undefined;
}

describe("loadConfig", () => {
  it("does not force mock mode merely because COS_WEBHOOK_URL is unset", () => {
    const config = testConfig({ MOCK_COS: undefined, COS_WEBHOOK_URL: undefined });
    expect(config.mockCos).toBe(false);
    expect(config.skipVerify).toBe(true);
  });

  it("fails closed if DEV_SKIP_VERIFY is set in production", () => {
    expect(() =>
      loadConfig({
        NODE_ENV: "production",
        DEV_SKIP_VERIFY: "1",
      }),
    ).toThrow(/DEV_SKIP_VERIFY/);
  });

  it("allows verify in production when skip flag is off", () => {
    const config = loadConfig({
      NODE_ENV: "production",
      COS_WEBHOOK_URL: "https://example.com/hook",
      COS_WEBHOOK_KEY: "secret",
    });
    expect(config.skipVerify).toBe(false);
    expect(config.mockCos).toBe(false);
  });

  it("maps ALEXA_GROKI_SKILL_ID without changing the bots skill id", () => {
    const config = loadConfig({
      NODE_ENV: "test",
      SKILL_APPLICATION_ID: "amzn1.ask.skill.bots",
      ALEXA_GROKI_SKILL_ID: "amzn1.ask.skill.groki",
    });
    expect(config.skillApplicationId).toBe("amzn1.ask.skill.bots");
    expect(config.alexaGrokiSkillId).toBe("amzn1.ask.skill.groki");
  });

  it("maps COS_WEBHOOK_URL and COS_WEBHOOK_KEY onto Chief", () => {
    const config = loadConfig({
      NODE_ENV: "test",
      COS_WEBHOOK_URL: "https://example.com/chief",
      COS_WEBHOOK_KEY: "chief-key",
    });
    expect(config.bots.find((bot) => bot.id === "chief")).toMatchObject({
      url: "https://example.com/chief",
      key: "chief-key",
    });
  });
});

describe("Alexa request → response shape", () => {
  it("LaunchRequest returns welcome speech and keeps session open", async () => {
    const result = await handleAlexaRequest(testConfig(), loadFixture("launch.json"));
    expect(result.version).toBe("1.0");
    expect(speechText(result)).toBe(SPEECH.welcome);
    expect(result.response.shouldEndSession).toBe(false);
  });

  it("AskIntent mock-wakes CoS and returns ack speech", async () => {
    const result = await handleAlexaRequest(
      testConfig(),
      loadFixture("ask-intent.json"),
    );
    expect(result.version).toBe("1.0");
    expect(speechText(result)).toBe("Listo, Chief ya está en eso.");
    expect(result.response.shouldEndSession).toBe(true);
  });

  it("AskIntent with empty query asks for clarification", async () => {
    const envelope = loadFixture("ask-intent.json") as {
      request: { intent: { slots: { query: { value?: string } } } };
    };
    envelope.request.intent.slots.query.value = "";
    const result = await handleAlexaRequest(testConfig(), envelope);
    expect(speechText(result)).toBe(SPEECH.ackEmptyQuery);
    expect(result.response.shouldEndSession).toBe(false);
  });

  it("HelpIntent returns help speech", async () => {
    const result = await handleAlexaRequest(testConfig(), loadFixture("help.json"));
    expect(speechText(result)).toBe(SPEECH.help);
  });

  it("AskIntent speaks wake-failed ack when webhook errors", async () => {
    const fetchImpl = vi.fn(async () => new Response("nope", { status: 503 }));
    const config = testConfig({
      MOCK_COS: "0",
      COS_WEBHOOK_URL: "https://example.com/hook",
      COS_WEBHOOK_KEY: "test-key",
    });

    const original = globalThis.fetch;
    globalThis.fetch = fetchImpl as unknown as typeof fetch;
    try {
      const result = await handleAlexaRequest(config, loadFixture("ask-intent.json"));
      expect(speechText(result)).toBe(SPEECH.ackWakeFailed);
      expect(fetchImpl).toHaveBeenCalledOnce();
      const [, init] = fetchImpl.mock.calls[0]!;
      expect((init as RequestInit).method).toBe("POST");
      const headers = (init as RequestInit).headers as Record<string, string>;
      expect(headers.Authorization).toBe("Bearer test-key");
      expect(headers["X-Automation-Key"]).toBe("test-key");
      const body = JSON.parse(String((init as RequestInit).body));
      expect(body).toMatchObject({
        query: "what's on my calendar tomorrow",
        source: "alexa",
        requestId: "amzn1.echo-api.request.test-ask",
      });
    } finally {
      globalThis.fetch = original;
    }
  });
});

describe("voice read-only policy", () => {
  it("handleAlexaRequest AskIntent POSTs mode read-only + policy", async () => {
    const fetchImpl = vi.fn(async () => new Response("{}", { status: 200 }));
    const original = globalThis.fetch;
    globalThis.fetch = fetchImpl as unknown as typeof fetch;
    try {
      const result = await handleAlexaRequest(
        testConfig({ MOCK_COS: "0", COS_WEBHOOK_URL: "https://example.com/hook", COS_WEBHOOK_KEY: "k" }),
        loadFixture("ask-intent.json"),
      );
      expect(speechText(result)).toBe("Listo, Chief ya está en eso.");
      const body = JSON.parse(String((fetchImpl.mock.calls[0]![1] as RequestInit).body));
      expect(body).toMatchObject({ mode: "read-only", policy: VOICE_POLICY, source: "alexa" });
      expect(body.message.startsWith(VOICE_POLICY)).toBe(true);
    } finally {
      globalThis.fetch = original;
    }
  });

  it("wakeCos always adds the policy even if caller omits it", async () => {
    const fetchImpl = vi.fn(async () => new Response("{}", { status: 200 }));
    await wakeCos(
      { query: "send an email", source: "alexa", requestId: "r", timestamp: "t" },
      { url: "https://example.com/hook", key: undefined, mock: false, timeoutMs: 1000, fetchImpl: fetchImpl as unknown as typeof fetch },
    );
    const body = JSON.parse(String((fetchImpl.mock.calls[0]![1] as RequestInit).body));
    expect(body.mode).toBe(VOICE_MODE);
    expect(body.policy).toContain("needs the owner's explicit confirm in chat first");
  });

  it("spoken ack names the routed bot in Spanish", async () => {
    const result = await handleAlexaRequest(testConfig(), loadFixture("ask-intent.json"));
    expect(speechText(result)).toBe("Listo, Chief ya está en eso.");
  });
});

describe("wakeCos", () => {
  it("mock mode logs payload and returns ok without calling fetch", async () => {
    const fetchImpl = vi.fn();
    const logs: unknown[] = [];
    const result = await wakeCos(
      {
        query: "check calendar",
        source: "alexa",
        requestId: "req-1",
        timestamp: "2026-10-05T21:00:00Z",
      },
      {
        url: undefined,
        key: undefined,
        mock: true,
        timeoutMs: 1000,
        fetchImpl: fetchImpl as unknown as typeof fetch,
        log: (_m, data) => logs.push(data),
      },
    );
    expect(result).toEqual({ ok: true, mocked: true });
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(logs[0]).toMatchObject({ query: "check calendar", source: "alexa" });
  });

  it("posts JSON with auth headers on success", async () => {
    const fetchImpl = vi.fn(
      async () =>
        new Response(JSON.stringify({ success: true, runUuid: "abc" }), {
          status: 200,
        }),
    );
    const result = await wakeCos(
      {
        query: "draft a reply",
        source: "alexa",
        requestId: "req-2",
        timestamp: "2026-10-05T21:01:00Z",
      },
      {
        url: "https://example.com/hook",
        key: "secret",
        mock: false,
        timeoutMs: 1000,
        fetchImpl: fetchImpl as unknown as typeof fetch,
      },
    );
    expect(result).toEqual({ ok: true, mocked: false, status: 200 });
    expect(fetchImpl).toHaveBeenCalledOnce();
  });

  it("returns ok:false on abort/timeout", async () => {
    const fetchImpl = vi.fn(async () => {
      const err = new Error("aborted");
      err.name = "AbortError";
      throw err;
    });
    const result = await wakeCos(
      {
        query: "slow",
        source: "alexa",
        requestId: "req-3",
        timestamp: "2026-10-05T21:02:00Z",
      },
      {
        url: "https://example.com/hook",
        key: "secret",
        mock: false,
        timeoutMs: 50,
        fetchImpl: fetchImpl as unknown as typeof fetch,
      },
    );
    expect(result.ok).toBe(false);
    expect(result.mocked).toBe(false);
  });
});

describe("signature verify helpers", () => {
  it("accepts Amazon Echo API cert URLs", () => {
    expect(() =>
      validateCertificateUrl(
        "https://s3.amazonaws.com/echo.api/echosecure.pem",
      ),
    ).not.toThrow();
  });

  it("rejects non-Amazon cert URLs", () => {
    expect(() =>
      validateCertificateUrl("https://evil.example/echo.api/cert.pem"),
    ).toThrow(AlexaVerifyError);
  });

  it("rejects missing signature headers (fail closed)", async () => {
    await expect(
      verifyAlexaRequest(JSON.stringify(loadFixture("launch.json")), {}),
    ).rejects.toThrow(/Missing Certificate/);
  });

  it("rejects stale timestamps", () => {
    const body = JSON.stringify({
      request: { timestamp: "2020-01-01T00:00:00Z", type: "LaunchRequest" },
    });
    expect(() => verifyTimestamp(body)).toThrow(/tolerance/);
  });
});

describe("HTTP /alexa skip-verify path", () => {
  it("GET /health returns 200", async () => {
    const res = await handleHttpRequest(
      new Request("http://127.0.0.1/health"),
      testConfig(),
    );
    expect(res.status).toBe(200);
    const json = (await res.json()) as { ok: boolean };
    expect(json.ok).toBe(true);
  });

  it("POST /alexa LaunchRequest returns welcome speech", async () => {
    const res = await handleHttpRequest(
      new Request("http://127.0.0.1/alexa", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(loadFixture("launch.json")),
      }),
      testConfig(),
    );
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      version: string;
      response: { outputSpeech?: { ssml?: string }; shouldEndSession?: boolean };
    };
    expect(json.version).toBe("1.0");
    expect(speechText(json)).toBe(SPEECH.welcome);
  });

  it("POST /alexa AskIntent returns mock ack", async () => {
    const res = await handleHttpRequest(
      new Request("http://127.0.0.1/alexa", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(loadFixture("ask-intent.json")),
      }),
      testConfig(),
    );
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      response: { outputSpeech?: { ssml?: string }; shouldEndSession?: boolean };
    };
    expect(speechText(json)).toBe("Listo, Chief ya está en eso.");
    expect(json.response.shouldEndSession).toBe(true);
  });

  it("production config rejects unsigned POST /alexa", async () => {
    const config = loadConfig({
      NODE_ENV: "production",
      COS_WEBHOOK_URL: "https://example.com/hook",
      COS_WEBHOOK_KEY: "secret",
      SKILL_APPLICATION_ID: "amzn1.ask.skill.test-app-id",
    });
    const res = await handleHttpRequest(
      new Request("http://127.0.0.1/alexa", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(loadFixture("launch.json")),
      }),
      config,
    );
    expect(res.status).toBe(400);
    const json = (await res.json()) as { error: string };
    expect(json.error).toBe("invalid_alexa_signature");
  });

  it("Express createApp POST /alexa works with skip verify", async () => {
    const config = testConfig();
    const app = createApp(config);

    const response = await new Promise<{ status: number; body: string }>(
      (resolve, reject) => {
        const server = app.listen(0, "127.0.0.1", async () => {
          try {
            const addr = server.address();
            if (!addr || typeof addr === "string") {
              throw new Error("no port");
            }
            const res = await fetch(`http://127.0.0.1:${addr.port}/alexa`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(loadFixture("ask-intent.json")),
            });
            const body = await res.text();
            resolve({ status: res.status, body });
          } catch (err) {
            reject(err);
          } finally {
            server.close();
          }
        });
      },
    );

    expect(response.status).toBe(200);
    expect(speechText(JSON.parse(response.body))).toBe("Listo, Chief ya está en eso.");
  });
});

describe("HTTP /alexa skill application ID check", () => {
  const SKILL_ID = "amzn1.ask.skill.test-app-id";

  function postAlexa(body: unknown) {
    return new Request("http://127.0.0.1/alexa", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  }

  /** Real (non-mock) webhook config so any wake would hit the fetch spy. */
  function liveWakeConfig(overrides: Record<string, string | undefined> = {}) {
    return testConfig({
      MOCK_COS: "0",
      COS_WEBHOOK_URL: "https://example.com/hook",
      COS_WEBHOOK_KEY: "test-key",
      SKILL_APPLICATION_ID: SKILL_ID,
      ...overrides,
    });
  }

  async function withFetchSpy<T>(
    fn: (spy: ReturnType<typeof vi.fn>) => Promise<T>,
  ): Promise<T> {
    const spy = vi.fn(async () => new Response("{}", { status: 200 }));
    const original = globalThis.fetch;
    globalThis.fetch = spy as unknown as typeof fetch;
    try {
      return await fn(spy);
    } finally {
      globalThis.fetch = original;
    }
  }

  it("matching applicationId passes and wakes CoS", async () => {
    await withFetchSpy(async (spy) => {
      const res = await handleHttpRequest(
        postAlexa(loadFixture("ask-intent.json")),
        liveWakeConfig(),
      );
      expect(res.status).toBe(200);
      expect(speechText(await res.json())).toBe("Listo, Chief ya está en eso.");
      expect(spy).toHaveBeenCalledOnce();
    });
  });

  it("HTTP AskIntent wake body is read-only with policy; ack unchanged", async () => {
    await withFetchSpy(async (spy) => {
      const res = await handleHttpRequest(
        postAlexa(loadFixture("ask-intent.json")),
        liveWakeConfig(),
      );
      expect(speechText(await res.json())).toBe("Listo, Chief ya está en eso.");
      const [, init] = spy.mock.calls[0]!;
      const body = JSON.parse(String((init as RequestInit).body));
      expect(body.mode).toBe("read-only");
      expect(body.policy).toBe(VOICE_POLICY);
      expect(body.policy).toContain("speaker is not verified");
      expect(body.message.startsWith(VOICE_POLICY)).toBe(true);
      expect(body.message).toContain("what's on my calendar tomorrow");
      expect(body.query).toBe("what's on my calendar tomorrow");
    });
  });

  it("falls back to session.application.applicationId", async () => {
    const envelope = loadFixture("ask-intent.json") as {
      context?: unknown;
    };
    delete envelope.context;
    await withFetchSpy(async (spy) => {
      const res = await handleHttpRequest(postAlexa(envelope), liveWakeConfig());
      expect(res.status).toBe(200);
      expect(spy).toHaveBeenCalledOnce();
    });
  });

  it("wrong applicationId gets 400 and does not wake CoS", async () => {
    const envelope = loadFixture("ask-intent.json") as {
      session: { application: { applicationId: string } };
      context: { System: { application: { applicationId: string } } };
    };
    envelope.session.application.applicationId = "amzn1.ask.skill.someone-else";
    envelope.context.System.application.applicationId =
      "amzn1.ask.skill.someone-else";
    await withFetchSpy(async (spy) => {
      const res = await handleHttpRequest(postAlexa(envelope), liveWakeConfig());
      expect(res.status).toBe(400);
      expect(((await res.json()) as { error: string }).error).toBe(
        "invalid_application_id",
      );
      expect(spy).not.toHaveBeenCalled();
    });
  });

  it("context applicationId wins over a matching session one", async () => {
    const envelope = loadFixture("ask-intent.json") as {
      context: { System: { application: { applicationId: string } } };
    };
    envelope.context.System.application.applicationId =
      "amzn1.ask.skill.someone-else";
    await withFetchSpy(async (spy) => {
      const res = await handleHttpRequest(postAlexa(envelope), liveWakeConfig());
      expect(res.status).toBe(400);
      expect(spy).not.toHaveBeenCalled();
    });
  });

  it("missing applicationId gets 400 and does not wake CoS", async () => {
    const envelope = loadFixture("ask-intent.json") as {
      session?: unknown;
      context?: unknown;
    };
    delete envelope.session;
    delete envelope.context;
    await withFetchSpy(async (spy) => {
      const res = await handleHttpRequest(postAlexa(envelope), liveWakeConfig());
      expect(res.status).toBe(400);
      expect(((await res.json()) as { error: string }).error).toBe(
        "invalid_application_id",
      );
      expect(spy).not.toHaveBeenCalled();
    });
  });

  it("production with no SKILL_APPLICATION_ID rejects everything (fail closed)", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const config = loadConfig({
        NODE_ENV: "production",
        COS_WEBHOOK_URL: "https://example.com/hook",
        COS_WEBHOOK_KEY: "secret",
      });
      await withFetchSpy(async (spy) => {
        for (const name of ["launch.json", "ask-intent.json", "help.json"]) {
          const res = await handleHttpRequest(postAlexa(loadFixture(name)), config);
          expect(res.status).toBe(400);
          expect(((await res.json()) as { error: string }).error).toBe(
            "skill_id_not_configured",
          );
        }
        // No cert fetch, no CoS wake.
        expect(spy).not.toHaveBeenCalled();
      });
      expect(
        errors.mock.calls.some((c) => String(c[0]).includes("SKILL_APPLICATION_ID")),
      ).toBe(true);
    } finally {
      errors.mockRestore();
    }
  });

  it("Worker maps SKILL_APPLICATION_ID from env", async () => {
    const res = await worker.fetch(
      postAlexa({
        ...(loadFixture("launch.json") as object),
        context: { System: { application: { applicationId: "amzn1.ask.skill.nope" } } },
      }),
      {
        NODE_ENV: "development",
        DEV_SKIP_VERIFY: "1",
        MOCK_COS: "1",
        SKILL_APPLICATION_ID: SKILL_ID,
      },
    );
    expect(res.status).toBe(400);
  });
});

describe("CAL-1325 characterization", () => {
  it("invalid JSON on /alexa and / returns 400 invalid_json", async () => {
    for (const path of ["/alexa", "/"]) {
      const res = await handleHttpRequest(
        new Request(`http://127.0.0.1${path}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: "{",
        }),
        testConfig({ SKILL_APPLICATION_ID: "amzn1.ask.skill.test-app-id" }),
      );
      expect(res.status).toBe(400);
      expect(((await res.json()) as { error: string }).error).toBe("invalid_json");
    }
  });

  it("handler error on /alexa returns 200 with the wake-failed phrase", async () => {
    const log = vi.spyOn(console, "log").mockImplementation((message) => {
      if (message === "[alexa] response") {
        throw new Error("handler failed");
      }
    });
    try {
      const res = await handleHttpRequest(
        new Request("http://127.0.0.1/alexa", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(loadFixture("launch.json")),
        }),
        testConfig({ SKILL_APPLICATION_ID: "amzn1.ask.skill.test-app-id" }),
      );
      expect(res.status).toBe(200);
      expect(speechText(await res.json())).toBe(SPEECH.ackWakeFailed);
    } finally {
      log.mockRestore();
    }
  });

  it("production with no SKILL_APPLICATION_ID rejects POST /", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const config = loadConfig({
        NODE_ENV: "production",
        COS_WEBHOOK_URL: "https://example.com/hook",
        COS_WEBHOOK_KEY: "secret",
      });
      const res = await handleHttpRequest(
        new Request("http://127.0.0.1/", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(loadFixture("launch.json")),
        }),
        config,
      );
      expect(res.status).toBe(400);
      expect(((await res.json()) as { error: string }).error).toBe(
        "skill_id_not_configured",
      );
    } finally {
      errors.mockRestore();
    }
  });

  it("production config rejects unsigned POST /", async () => {
    const config = loadConfig({
      NODE_ENV: "production",
      COS_WEBHOOK_URL: "https://example.com/hook",
      COS_WEBHOOK_KEY: "secret",
      SKILL_APPLICATION_ID: "amzn1.ask.skill.test-app-id",
    });
    const res = await handleHttpRequest(
      new Request("http://127.0.0.1/", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(loadFixture("launch.json")),
      }),
      config,
    );
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBe(
      "invalid_alexa_signature",
    );
  });
});

describe("Cloudflare Worker entry", () => {
  it("maps Worker env to production verify-on config", () => {
    const config = configFromWorkerEnv({
      NODE_ENV: "production",
      COS_WEBHOOK_URL: "https://example.com/hook",
      COS_WEBHOOK_KEY: "secret",
    });
    expect(config.skipVerify).toBe(false);
    expect(config.mockCos).toBe(false);
  });

  it("fetch GET /health returns 200", async () => {
    const res = await worker.fetch(new Request("https://example.workers.dev/health"), {
      NODE_ENV: "development",
      DEV_SKIP_VERIFY: "1",
      MOCK_COS: "1",
    });
    expect(res.status).toBe(200);
  });

  it("fetch POST /alexa returns ack in mock mode", async () => {
    const res = await worker.fetch(
      new Request("https://example.workers.dev/alexa", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(loadFixture("ask-intent.json")),
      }),
      {
        NODE_ENV: "development",
        DEV_SKIP_VERIFY: "1",
        MOCK_COS: "1",
      },
    );
    expect(res.status).toBe(200);
    expect(speechText(await res.json())).toBe("Listo, Chief ya está en eso.");
  });
});

function askWithQuery(query: string) {
  const envelope = loadFixture("ask-intent.json") as {
    request: { intent: { slots: { query: { value?: string } } } };
  };
  envelope.request.intent.slots.query.value = query;
  return envelope;
}

describe("active bot routing", () => {
  it("defaults to Chief and strips Linxis / Lingxis prefixes", () => {
    const bots = testConfig().bots;
    expect(routeVoiceQuery("qué hay para hoy", bots)).toMatchObject({
      query: "qué hay para hoy",
      bot: { id: "chief" },
    });
    expect(routeVoiceQuery("que Linxis: qué hay listo", bots)).toMatchObject({
      query: "qué hay listo",
      bot: { id: "linxis", displayName: "Linxis" },
    });
    expect(routeVoiceQuery("que Lingxis: revisa el radar", bots)).toMatchObject({
      query: "revisa el radar",
      bot: { id: "linxis" },
    });
    expect(routeVoiceQuery("que Linxis qué hay listo", bots)).toMatchObject({
      query: "qué hay listo",
      bot: { id: "linxis" },
    });
    expect(routeVoiceQuery("que Lingxis revisa el radar", bots)).toMatchObject({
      query: "revisa el radar",
      bot: { id: "linxis" },
    });
  });

  it("routes a configured extra bot and leaves unknown prefixes on Chief", () => {
    const config = testConfig({
      NEMO_WEBHOOK_URL: "https://example.com/nemo",
      NEMO_WEBHOOK_KEY: "nemo-key",
    });
    expect(routeVoiceQuery("que Nemo: lee el cuento", config.bots)).toMatchObject({
      query: "lee el cuento",
      bot: { id: "nemo" },
    });
    expect(routeVoiceQuery("que Otro: sigue", config.bots).bot.id).toBe("chief");
  });

  it("AskIntent que Linxis wakes the Linxis webhook and speaks the Linxis ack", async () => {
    const fetchImpl = vi.fn(async () => new Response("{}", { status: 200 }));
    const original = globalThis.fetch;
    globalThis.fetch = fetchImpl as unknown as typeof fetch;
    try {
      const result = await handleAlexaRequest(
        testConfig({
          MOCK_COS: "0",
          COS_WEBHOOK_URL: "https://example.com/chief",
          COS_WEBHOOK_KEY: "chief-key",
          LINXIS_WEBHOOK_URL: "https://example.com/linxis",
          LINXIS_WEBHOOK_KEY: "linxis-key",
        }),
        askWithQuery("que Linxis: qué hay listo para revisar"),
      );
      expect(speechText(result)).toBe(ackForBot("Linxis"));
      expect(fetchImpl).toHaveBeenCalledOnce();
      expect(String(fetchImpl.mock.calls[0]![0])).toBe("https://example.com/linxis");
      const body = JSON.parse(String((fetchImpl.mock.calls[0]![1] as RequestInit).body));
      expect(body.query).toBe("qué hay listo para revisar");
      expect(body.mode).toBe("read-only");
    } finally {
      globalThis.fetch = original;
    }
  });

  it("AskIntent que Linxis without a colon still wakes Linxis", async () => {
    const fetchImpl = vi.fn(async () => new Response("{}", { status: 200 }));
    const original = globalThis.fetch;
    globalThis.fetch = fetchImpl as unknown as typeof fetch;
    try {
      const result = await handleAlexaRequest(
        testConfig({
          MOCK_COS: "0",
          COS_WEBHOOK_URL: "https://example.com/chief",
          LINXIS_WEBHOOK_URL: "https://example.com/linxis",
        }),
        askWithQuery("que Linxis qué hay listo para revisar"),
      );
      expect(speechText(result)).toBe(ackForBot("Linxis"));
      expect(String(fetchImpl.mock.calls[0]![0])).toBe("https://example.com/linxis");
    } finally {
      globalThis.fetch = original;
    }
  });

  it("wakes Linxis even when the Chief webhook URL is unset", async () => {
    const fetchImpl = vi.fn(async () => new Response("{}", { status: 200 }));
    const original = globalThis.fetch;
    globalThis.fetch = fetchImpl as unknown as typeof fetch;
    try {
      const result = await handleAlexaRequest(
        testConfig({
          MOCK_COS: "0",
          COS_WEBHOOK_URL: undefined,
          LINXIS_WEBHOOK_URL: "https://example.com/linxis",
        }),
        askWithQuery("que Linxis: qué hay listo"),
      );
      expect(speechText(result)).toBe(ackForBot("Linxis"));
      expect(fetchImpl).toHaveBeenCalledOnce();
      expect(String(fetchImpl.mock.calls[0]![0])).toBe("https://example.com/linxis");
    } finally {
      globalThis.fetch = original;
    }
  });

  it("leaves an unknown spoken prefix on Chief with the full phrase", () => {
    const config = testConfig();
    expect(config.bots.map((bot) => bot.id)).toEqual(["chief", "linxis"]);
    const routed = routeVoiceQuery("que Nadie: resumen del radar", config.bots);
    expect(routed.bot.id).toBe("chief");
    expect(routed.query).toBe("que Nadie: resumen del radar");
  });

  it("skill models and current design docs list only active bots", () => {
    const docsAndManifest = [
      "skill-package/skill.json",
      "docs/DISENO-MVP.md",
      "docs/DISENO-MVP.en.md",
    ];
    for (const rel of docsAndManifest) {
      const text = readFileSync(join(__dirname, "..", rel), "utf8");
      expect(text.toLowerCase()).toMatch(/chief/);
      expect(text.toLowerCase()).toMatch(/linxis/);
    }
    for (const rel of [
      "skill-package/interactionModels/custom/es-ES.json",
      "skill-package/interactionModels/custom/en-US.json",
      "skill-package/interactionModels/custom/en-GB.json",
    ]) {
      const text = readFileSync(join(__dirname, "..", rel), "utf8");
      expect(text).toMatch(/AskIntent/);
      expect(text).toMatch(/PlayRobotAudioIntent/);
      expect(text).not.toMatch(/que linxis \{query\}/i);
      expect(text).not.toMatch(/que lingxis \{query\}/i);
    }
  });
});

describe("robot music station", () => {
  const BRIDGE = "https://bridge.example/now";
  const AUDIO = "https://bridge.example/audio/track.mp3";

  function bridgeConfig(overrides: Record<string, string | undefined> = {}) {
    return testConfig({
      ROBOT_BRIDGE_URL: BRIDGE,
      ROBOT_BRIDGE_TOKEN: "bridge-token",
      CF_ACCESS_CLIENT_ID: "cf-id",
      CF_ACCESS_CLIENT_SECRET: "cf-secret",
      ...overrides,
    });
  }

  async function withFetchJson<T>(
    payload: unknown,
    fn: (spy: ReturnType<typeof vi.fn>) => Promise<T>,
    status = 200,
  ): Promise<T> {
    const spy = vi.fn(async () => new Response(JSON.stringify(payload), { status }));
    const original = globalThis.fetch;
    globalThis.fetch = spy as unknown as typeof fetch;
    try {
      return await fn(spy);
    } finally {
      globalThis.fetch = original;
    }
  }

  it("PlayRobotAudioIntent returns AudioPlayer.Play for a same-origin HTTPS URL", async () => {
    await withFetchJson({ url: AUDIO, token: "track-1" }, async (spy) => {
      const res = await handleHttpRequest(
        new Request("http://127.0.0.1/alexa", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(loadFixture("play-robot-audio.json")),
        }),
        bridgeConfig(),
      );
      expect(res.status).toBe(200);
      const json = (await res.json()) as {
        response: {
          shouldEndSession?: boolean;
          directives?: Array<{
            type: string;
            playBehavior?: string;
            audioItem?: { stream?: { url?: string; token?: string; offsetInMilliseconds?: number } };
          }>;
        };
      };
      expect(json.response.shouldEndSession).toBe(true);
      expect(json.response.directives?.[0]).toMatchObject({
        type: "AudioPlayer.Play",
        playBehavior: "REPLACE_ALL",
        audioItem: {
          stream: {
            url: AUDIO,
            token: AUDIO,
            offsetInMilliseconds: 0,
          },
        },
      });
      const called = new URL(String(spy.mock.calls[0]![0]));
      expect(called.origin + called.pathname).toBe(BRIDGE);
      expect(called.searchParams.get("q")).toBe("la música del robot");
      const headers = (spy.mock.calls[0]![1] as RequestInit).headers as Record<string, string>;
      expect(headers.Authorization).toBe("Bearer bridge-token");
      expect(headers["CF-Access-Client-Id"]).toBe("cf-id");
      expect(headers["CF-Access-Client-Secret"]).toBe("cf-secret");
      expect((spy.mock.calls[0]![1] as RequestInit).redirect).toBe("error");
    });
  });

  it("does not follow a bridge redirect or forward CF-Access headers", async () => {
    const spy = vi.fn(async () => {
      throw new TypeError("redirect");
    });
    const original = globalThis.fetch;
    globalThis.fetch = spy as unknown as typeof fetch;
    try {
      const result = await handleAlexaRequest(
        bridgeConfig(),
        loadFixture("play-robot-audio.json"),
      );
      expect(speechText(result)).toBe(SPEECH.audioFailed);
      expect((spy.mock.calls[0]![1] as RequestInit).redirect).toBe("error");
    } finally {
      globalThis.fetch = original;
    }
  });

  it("rejects HTTP or foreign-origin audio URLs with a spoken error", async () => {
    expect(isAllowedBridgeAudioUrl("http://bridge.example/audio/track.mp3", BRIDGE)).toBe(false);
    expect(isAllowedBridgeAudioUrl("https://evil.example/track.mp3", BRIDGE)).toBe(false);
    expect(isAllowedBridgeAudioUrl(AUDIO, BRIDGE)).toBe(true);

    await withFetchJson({ url: "http://bridge.example/audio/track.mp3" }, async () => {
      const result = await handleAlexaRequest(
        bridgeConfig(),
        loadFixture("play-robot-audio.json"),
      );
      expect(speechText(result)).toBe(SPEECH.audioRejected);
      expect((result.response as { directives?: unknown }).directives).toBeUndefined();
    });

    await withFetchJson({ url: "https://evil.example/track.mp3" }, async () => {
      const result = await handleAlexaRequest(
        bridgeConfig(),
        loadFixture("play-robot-audio.json"),
      );
      expect(speechText(result)).toBe(SPEECH.audioRejected);
    });
  });

  it("Pause, Stop, and Cancel return AudioPlayer.Stop", async () => {
    for (const name of ["AMAZON.PauseIntent", "AMAZON.StopIntent", "AMAZON.CancelIntent"]) {
      const envelope = loadFixture("pause.json") as {
        request: { intent: { name: string } };
      };
      envelope.request.intent.name = name;
      const result = await handleAlexaRequest(testConfig(), envelope);
      expect(result.response.shouldEndSession).toBe(true);
      expect(
        (result.response as { directives?: Array<{ type: string }> }).directives,
      ).toEqual([{ type: "AudioPlayer.Stop" }]);
    }
  });

  it("LaunchRequest speaks through the shared speech envelope", async () => {
    const result = await handleAlexaRequest(testConfig(), loadFixture("launch.json"));
    expect(speechText(result)).toBe(SPEECH.welcome);
    expect(result.response.shouldEndSession).toBe(false);
  });

  it("ResumeIntent replays the last validated token and offset", async () => {
    const envelope = loadFixture("pause.json") as {
      request: { intent: { name: string } };
    };
    envelope.request.intent.name = "AMAZON.ResumeIntent";
    const result = await handleAlexaRequest(bridgeConfig(), envelope);
    expect(
      (result.response as { directives?: Array<{ audioItem?: { stream?: { offsetInMilliseconds?: number; url?: string } } }> })
        .directives?.[0]?.audioItem?.stream,
    ).toMatchObject({ url: AUDIO, offsetInMilliseconds: 1200 });
  });

  it("AudioPlayer playback events return 200 with an empty Alexa body", async () => {
    const types = [
      "AudioPlayer.PlaybackStarted",
      "AudioPlayer.PlaybackFinished",
      "AudioPlayer.PlaybackStopped",
      "AudioPlayer.PlaybackNearlyFinished",
      "AudioPlayer.PlaybackFailed",
    ];
    for (const type of types) {
      const envelope = loadFixture("playback-started.json") as {
        request: { type: string };
      };
      envelope.request.type = type;
      const res = await handleHttpRequest(
        new Request("http://127.0.0.1/alexa", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(envelope),
        }),
        testConfig({ SKILL_APPLICATION_ID: "amzn1.ask.skill.test-app-id" }),
      );
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ version: "1.0", response: {} });
    }
  });
});

describe("CAL-1324 characterization", () => {
  const bridge = {
    url: "https://bridge.example/alexa/canciones",
    token: "bridge-token",
    cfAccessClientId: "cf-id",
    cfAccessClientSecret: "cf-secret",
  };

  it("rejects HTTP, credentialed, and foreign audio URLs", async () => {
    expect(isAllowedBridgeAudioUrl("http://bridge.example/medios/ticket-1", bridge.url)).toBe(false);
    expect(
      isAllowedBridgeAudioUrl("https://user:pass@bridge.example/medios/ticket-1", bridge.url),
    ).toBe(false);
    expect(isAllowedBridgeAudioUrl("https://evil.example/track.mp3", bridge.url)).toBe(false);
    const rejected = await fetchBridgeAudio(
      { ...bridge, url: "http://bridge.example/alexa/canciones" },
      "",
      1000,
    );
    expect(rejected).toEqual({ ok: false, reason: "rejected" });
  });

  it("audio GET sends Accept and the configured access headers", async () => {
    const spy = vi.fn(async () => new Response(JSON.stringify({ url: "https://bridge.example/medios/ticket-1", token: "track-1" }), { status: 200 }));
    const original = globalThis.fetch;
    globalThis.fetch = spy as unknown as typeof fetch;
    try {
      const result = await fetchBridgeAudio(bridge, "hola", 1000);
      expect(result.ok).toBe(true);
      expect(result.ok && result.audio.url).toBe("https://bridge.example/medios/ticket-1");
      const headers = (spy.mock.calls[0]![1] as RequestInit).headers as Record<string, string>;
      expect(headers).toEqual({
        Accept: "application/json",
        Authorization: "Bearer bridge-token",
        "CF-Access-Client-Id": "cf-id",
        "CF-Access-Client-Secret": "cf-secret",
      });
    } finally {
      globalThis.fetch = original;
    }
  });

  it("Chief resume waits the configured timeout above 7000 ms", async () => {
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
      const pending = handleAlexaRequest(
        testConfig({
          MOCK_COS: "0",
          SKILL_APPLICATION_ID: "amzn1.ask.skill.test-app-id",
          ROBOT_BRIDGE_URL: bridge.url,
          ROBOT_BRIDGE_TOKEN: bridge.token,
          CF_ACCESS_CLIENT_ID: bridge.cfAccessClientId,
          CF_ACCESS_CLIENT_SECRET: bridge.cfAccessClientSecret,
          COS_WEBHOOK_TIMEOUT_MS: "8000",
        }),
        {
          version: "1.0",
          session: { application: { applicationId: "amzn1.ask.skill.test-app-id" } },
          context: {
            System: { application: { applicationId: "amzn1.ask.skill.test-app-id" } },
          },
          request: { type: "IntentRequest", intent: { name: "AMAZON.ResumeIntent" } },
        },
      );
      await vi.advanceTimersByTimeAsync(7999);
      expect(spy).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1);
      const result = await pending;
      expect(speechText(result)).toBe(SPEECH.resumeFailed);
    } finally {
      globalThis.fetch = original;
      vi.useRealTimers();
    }
  });
});

describe("Voice Monkey", () => {
  it("does not wait for Voice Monkey before returning the Alexa ack", async () => {
    let release: (() => void) | undefined;
    const hung = new Promise<Response>((resolve) => {
      release = () => resolve(new Response("{}", { status: 200 }));
    });
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).includes("voice-monkey")) return hung;
      return new Response("{}", { status: 200 });
    });
    const original = globalThis.fetch;
    globalThis.fetch = fetchImpl as unknown as typeof fetch;
    try {
      const started = Date.now();
      const result = await handleAlexaRequest(
        testConfig({
          MOCK_COS: "0",
          COS_WEBHOOK_URL: "https://example.com/chief",
          VOICE_MONKEY_URL: "https://example.com/voice-monkey",
          VOICE_MONKEY_TOKEN: "vm-token",
          VOICE_MONKEY_DEVICE: "echo",
        }),
        loadFixture("ask-intent.json"),
      );
      expect(speechText(result)).toBe("Listo, Chief ya está en eso.");
      expect(Date.now() - started).toBeLessThan(1000);
      expect(fetchImpl.mock.calls.some((call) => String(call[0]).includes("voice-monkey"))).toBe(
        true,
      );
    } finally {
      release?.();
      globalThis.fetch = original;
    }
  });
});

