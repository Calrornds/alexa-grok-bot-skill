import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { loadConfig } from "../src/config.js";
import { handleHttpRequest } from "../src/http-app.js";
import { isSensitiveVoiceQuery } from "../src/routing.js";
import { tryTrustChain } from "../src/verify.js";
import worker from "../src/worker.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const fixturesDir = join(__dirname, "..", "fixtures");

function loadFixture(name: string): unknown {
  return JSON.parse(readFileSync(join(fixturesDir, name), "utf8"));
}

function testConfig(overrides: Record<string, string | undefined> = {}) {
  return loadConfig({
    NODE_ENV: "test",
    DEV_SKIP_VERIFY: "1",
    MOCK_COS: "1",
    PORT: "43127",
    SKILL_APPLICATION_ID: "amzn1.ask.skill.test-app-id",
    ALEXA_GROKI_SKILL_ID: "amzn1.ask.skill.groki-skill-id",
    ...overrides,
  });
}

function captureConsole(): { lines: string[]; restore: () => void } {
  const lines: string[] = [];
  const push = (...args: unknown[]) => {
    lines.push(
      args
        .map((arg) => (typeof arg === "string" ? arg : JSON.stringify(arg)))
        .join(" "),
    );
  };
  const log = vi.spyOn(console, "log").mockImplementation(push);
  const warn = vi.spyOn(console, "warn").mockImplementation(push);
  const error = vi.spyOn(console, "error").mockImplementation(push);
  return {
    lines,
    restore: () => {
      log.mockRestore();
      warn.mockRestore();
      error.mockRestore();
    },
  };
}

describe("request logs", () => {
  it("keeps request type and intent, and omits query and speech on /alexa", async () => {
    const query = "UNIQUE_QUERY_TOKEN_ALEXA";
    const envelope = loadFixture("ask-intent.json") as {
      request: { intent: { slots: { query: { value?: string } } } };
    };
    envelope.request.intent.slots.query.value = query;
    const captured = captureConsole();
    try {
      const res = await handleHttpRequest(
        new Request("http://localhost/alexa", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(envelope),
        }),
        testConfig(),
      );
      const body = (await res.json()) as {
        response: { outputSpeech?: { text?: string } };
      };
      const speech = body.response.outputSpeech?.text ?? "";
      const joined = captured.lines.join("\n");
      expect(speech.length).toBeGreaterThan(0);
      expect(joined).toContain("IntentRequest");
      expect(joined).toContain("AskIntent");
      expect(joined).not.toContain(query);
      expect(joined).not.toContain(speech);
    } finally {
      captured.restore();
    }
  });

  it("keeps request type, and omits speech on /alexa-groki", async () => {
    const captured = captureConsole();
    try {
      const res = await handleHttpRequest(
        new Request("http://localhost/alexa-groki", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            version: "1.0",
            session: {
              application: { applicationId: "amzn1.ask.skill.groki-skill-id" },
            },
            context: {
              System: {
                application: { applicationId: "amzn1.ask.skill.groki-skill-id" },
              },
            },
            request: {
              type: "LaunchRequest",
              requestId: "amzn1.echo-api.request.groki-log",
              timestamp: "2026-10-05T21:00:00Z",
            },
          }),
        }),
        testConfig(),
      );
      const body = (await res.json()) as {
        response: { outputSpeech?: { text?: string } };
      };
      const speech = body.response.outputSpeech?.text ?? "";
      const joined = captured.lines.join("\n");
      expect(speech.length).toBeGreaterThan(0);
      expect(joined).toContain("LaunchRequest");
      expect(joined).not.toContain(speech);
    } finally {
      captured.restore();
    }
  });

  it("omits Groki query and SSML speech from /alexa-groki logs", async () => {
    const query = "hora de dormir";
    const fetchImpl = vi.fn(
      async () =>
        new Response(JSON.stringify({ ok: true, accion: "dormir" }), {
          status: 200,
        }),
    );
    const original = globalThis.fetch;
    globalThis.fetch = fetchImpl as unknown as typeof fetch;
    const captured = captureConsole();
    try {
      const res = await handleHttpRequest(
        new Request("http://localhost/alexa-groki", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            version: "1.0",
            session: {
              application: { applicationId: "amzn1.ask.skill.groki-skill-id" },
            },
            context: {
              System: {
                application: { applicationId: "amzn1.ask.skill.groki-skill-id" },
              },
            },
            request: {
              type: "IntentRequest",
              requestId: "amzn1.echo-api.request.groki-ssml-log",
              timestamp: "2026-10-05T21:00:00Z",
              intent: {
                name: "GrokiCaptureIntent",
                slots: { query: { name: "query", value: query } },
              },
            },
          }),
        }),
        testConfig({
          ROBOT_BRIDGE_URL: "https://bridge.example/alexa/canciones",
        }),
      );
      const body = (await res.json()) as {
        response: { outputSpeech?: { type?: string; ssml?: string } };
      };
      const ssml = body.response.outputSpeech?.ssml ?? "";
      const joined = captured.lines.join("\n");
      expect(body.response.outputSpeech?.type).toBe("SSML");
      expect(ssml.length).toBeGreaterThan(0);
      expect(joined).toContain("IntentRequest");
      expect(joined).toContain("GrokiCaptureIntent");
      expect(joined).not.toContain(query);
      expect(joined).not.toContain(ssml);
      expect(joined).not.toContain("Hora de dormir");
    } finally {
      captured.restore();
      globalThis.fetch = original;
    }
  });
});

describe("sensitive query matching", () => {
  it("treats médico with an accent as sensitive", () => {
    expect(isSensitiveVoiceQuery("medico")).toBe(true);
    expect(isSensitiveVoiceQuery("médico")).toBe(true);
    expect(isSensitiveVoiceQuery("qué hay para hoy")).toBe(false);
  });

  it("does not announce when the spoken query is médico", async () => {
    const fetchImpl = vi.fn(async () => new Response("{}", { status: 200 }));
    const original = globalThis.fetch;
    globalThis.fetch = fetchImpl as unknown as typeof fetch;
    const envelope = loadFixture("ask-intent.json") as {
      request: { intent: { slots: { query: { value?: string } } } };
    };
    envelope.request.intent.slots.query.value = "médico";
    const waited: Promise<unknown>[] = [];
    try {
      const res = await worker.fetch(
        new Request("https://example.workers.dev/alexa", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(envelope),
        }),
        {
          NODE_ENV: "development",
          DEV_SKIP_VERIFY: "1",
          MOCK_COS: "1",
          VOICE_MONKEY_URL: "https://example.com/voice-monkey",
          VOICE_MONKEY_TOKEN: "vm-token",
          VOICE_MONKEY_DEVICE: "echo",
        },
        {
          waitUntil(promise: Promise<unknown>) {
            waited.push(promise);
          },
        },
      );
      expect(res.status).toBe(200);
      expect(waited).toHaveLength(0);
      expect(
        fetchImpl.mock.calls.some((call) =>
          String(call[0]).includes("voice-monkey"),
        ),
      ).toBe(false);
    } finally {
      globalThis.fetch = original;
    }
  });
});

describe("Voice Monkey waitUntil", () => {
  it("registers the announce promise with Worker waitUntil", async () => {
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
    const waited: Promise<unknown>[] = [];
    try {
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
          VOICE_MONKEY_URL: "https://example.com/voice-monkey",
          VOICE_MONKEY_TOKEN: "vm-token",
          VOICE_MONKEY_DEVICE: "echo",
        },
        {
          waitUntil(promise: Promise<unknown>) {
            waited.push(promise);
          },
        },
      );
      expect(res.status).toBe(200);
      expect(waited).toHaveLength(1);
      let settled = false;
      void waited[0]!.then(() => {
        settled = true;
      });
      await Promise.resolve();
      expect(settled).toBe(false);
      release?.();
      await waited[0];
      expect(settled).toBe(true);
    } finally {
      release?.();
      globalThis.fetch = original;
    }
  });
});

describe("trust chain logging", () => {
  it("logs the failure reason and does not throw", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      await expect(
        tryTrustChain(
          "-----BEGIN CERTIFICATE-----\nnot-a-real-cert\n-----END CERTIFICATE-----",
        ),
      ).resolves.toBeUndefined();
      expect(warn.mock.calls.length).toBeGreaterThan(0);
      const logged = warn.mock.calls.map((call) => call.map(String).join(" ")).join("\n");
      expect(logged).toContain("[verify] trust chain check failed");
      const reason = logged.replace("[verify] trust chain check failed", "").trim();
      expect(reason.length).toBeGreaterThan(0);
    } finally {
      warn.mockRestore();
    }
  });
});

describe("bridge URL examples", () => {
  it("points ROBOT_BRIDGE_URL examples at /alexa/canciones", () => {
    const wrangler = readFileSync(join(__dirname, "..", "wrangler.toml"), "utf8");
    const envExample = readFileSync(join(__dirname, "..", ".env.example"), "utf8");
    expect(wrangler).toMatch(/ROBOT_BRIDGE_URL\s*=\s*".*\/alexa\/canciones"/);
    expect(envExample).toMatch(/ROBOT_BRIDGE_URL=.*\/alexa\/canciones/);
    expect(wrangler).not.toMatch(/ROBOT_BRIDGE_URL\s*=\s*".*\/audio"/);
    expect(envExample).not.toMatch(/ROBOT_BRIDGE_URL=.*\/audio/);
  });
});
