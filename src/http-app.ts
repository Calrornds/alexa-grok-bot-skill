import type { AppConfig, BotTarget } from "./config.js";
import { fetchBridgeAudio, isAllowedBridgeAudioUrl } from "./robot-audio.js";
import { isSensitiveVoiceQuery, routeVoiceQuery } from "./routing.js";
import {
  SPEECH,
  ackForBot,
  emptySkillResponse,
  playDirective,
  skillResponse,
  speak,
  stopDirective,
  type Response as AlexaResponse,
} from "./speech.js";
import { AlexaVerifyError, verifyAlexaRequest } from "./verify.js";
import { announceVoiceMonkey } from "./voice-monkey.js";
import { wakeCos, type WakePayload } from "./wake.js";
import {
  grokiApplicationIdAllowed,
  grokiSkillIdMisconfigured,
  handleGrokiAlexaEnvelope,
  GROKI_SPEECH,
} from "./groki-skill.js";

export type EnvLike = Record<string, string | undefined>;

export type WaitUntil = (promise: Promise<unknown>) => void;

type AlexaSlot = {
  name?: string;
  value?: string;
  confirmationStatus?: string;
};

type AlexaEnvelope = {
  session?: {
    application?: { applicationId?: string };
  };
  context?: {
    System?: {
      application?: { applicationId?: string };
    };
    AudioPlayer?: {
      token?: string;
      offsetInMilliseconds?: number;
      playerActivity?: string;
    };
  };
  request?: {
    type?: string;
    requestId?: string;
    timestamp?: string;
    token?: string;
    offsetInMilliseconds?: number;
    intent?: {
      name?: string;
      slots?: Record<string, AlexaSlot | undefined>;
    };
  };
};

type SkillEnvelope = {
  version: string;
  response: AlexaResponse;
};

const AUDIO_PLAYER_EVENTS = new Set([
  "AudioPlayer.PlaybackStarted",
  "AudioPlayer.PlaybackFinished",
  "AudioPlayer.PlaybackStopped",
  "AudioPlayer.PlaybackNearlyFinished",
  "AudioPlayer.PlaybackFailed",
]);

function alexaSpeech(
  text: string,
  options: { endSession?: boolean; reprompt?: string } = {},
): SkillEnvelope {
  return skillResponse(speak(text, options));
}

function jsonResponse(status: number, body: unknown): Response {
  const text = JSON.stringify(body);
  if (typeof text !== "string") {
    const fallback = JSON.stringify(alexaSpeech(SPEECH.ackWakeFailed));
    return new Response(fallback, {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Length": String(new TextEncoder().encode(fallback).length),
      },
    });
  }
  const bytes = new TextEncoder().encode(text);
  return new Response(bytes, {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Length": String(bytes.length),
    },
  });
}

function healthBody(config: AppConfig) {
  return {
    ok: true,
    mockCos: config.mockCos,
    skipVerify: config.skipVerify,
    nodeEnv: config.nodeEnv,
    skillIdEnforced: Boolean(config.skillApplicationId),
  };
}

export function envelopeApplicationId(envelope: AlexaEnvelope): string | undefined {
  return (
    envelope.context?.System?.application?.applicationId ??
    envelope.session?.application?.applicationId ??
    undefined
  );
}

function skillIdMisconfigured(config: AppConfig): boolean {
  return config.nodeEnv === "production" && !config.skillApplicationId;
}

function applicationIdAllowed(
  config: AppConfig,
  envelope: AlexaEnvelope,
): boolean {
  if (!config.skillApplicationId) {
    return config.nodeEnv !== "production";
  }
  return envelopeApplicationId(envelope) === config.skillApplicationId;
}

function slotValue(
  slots: Record<string, AlexaSlot | undefined> | undefined,
  name: string,
): string {
  const raw = slots?.[name]?.value ?? slots?.SearchQuery?.value ?? "";
  return raw.trim();
}

function playResponse(url: string, token: string, offset: number): SkillEnvelope {
  return skillResponse({
    shouldEndSession: true,
    directives: [playDirective(url, token, offset)],
  });
}

function stopResponse(): SkillEnvelope {
  return skillResponse({
    shouldEndSession: true,
    directives: [stopDirective()],
  });
}

function wakeLogData(data: unknown): unknown {
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    return data ?? "";
  }
  const record = { ...(data as Record<string, unknown>) };
  delete record.query;
  delete record.message;
  delete record.bodyText;
  return record;
}

async function wakeBot(
  config: AppConfig,
  bot: BotTarget,
  query: string,
  requestId: string,
  timestamp: string,
  waitUntil?: WaitUntil,
): Promise<SkillEnvelope> {
  const payload: WakePayload = {
    query,
    source: "alexa",
    requestId,
    timestamp,
  };

  const allowMock =
    (config.mockCos || !bot.url) && config.nodeEnv !== "production";
  if (config.nodeEnv === "production" && !bot.url) {
    console.error("[wake] webhook URL missing in production", { bot: bot.id });
    return alexaSpeech(SPEECH.ackWakeFailed, { endSession: true });
  }

  const result = await wakeCos(payload, {
    url: bot.url,
    key: bot.key,
    mock: allowMock,
    timeoutMs: config.cosWebhookTimeoutMs,
    log: (message, data) => {
      console.log(`[wake] ${message}`, wakeLogData(data));
    },
  });

  console.log("[wake] result", {
    bot: bot.id,
    ok: result.ok,
    mocked: result.mocked,
    status: "status" in result ? result.status : undefined,
    error: "error" in result ? result.error : undefined,
  });

  if (!result.ok) {
    return alexaSpeech(SPEECH.ackWakeFailed, { endSession: true });
  }

  const ack = ackForBot(bot.displayName);
  if (!isSensitiveVoiceQuery(query)) {
    const pending = announceVoiceMonkey(config.voiceMonkey, ack);
    waitUntil?.(pending);
  }
  return alexaSpeech(ack, { endSession: true });
}

async function playFromBridge(
  config: AppConfig,
  spokenQuery: string,
): Promise<SkillEnvelope> {
  const fetched = await fetchBridgeAudio(
    config.robotBridge,
    spokenQuery,
    config.cosWebhookTimeoutMs,
  );
  if (!fetched.ok) {
    const text =
      fetched.reason === "rejected" ? SPEECH.audioRejected : SPEECH.audioFailed;
    return alexaSpeech(text, { endSession: true });
  }
  return playResponse(fetched.audio.url, fetched.audio.url, 0);
}

async function resumePlayback(
  config: AppConfig,
  envelope: AlexaEnvelope,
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
    config.cosWebhookTimeoutMs,
  );
  if (fetched.ok) {
    return playResponse(fetched.audio.url, fetched.audio.url, offset);
  }
  return alexaSpeech(SPEECH.resumeFailed, { endSession: true });
}

async function handleAlexaEnvelope(
  config: AppConfig,
  envelope: AlexaEnvelope,
  waitUntil?: WaitUntil,
): Promise<SkillEnvelope> {
  const request = envelope.request;
  const type = request?.type ?? "";
  const intentName = request?.intent?.name ?? "";

  if (AUDIO_PLAYER_EVENTS.has(type)) {
    return emptySkillResponse();
  }

  if (type === "LaunchRequest") {
    return alexaSpeech(SPEECH.welcome, {
      endSession: false,
      reprompt: SPEECH.help,
    });
  }

  if (type === "SessionEndedRequest") {
    return { version: "1.0", response: { shouldEndSession: true } };
  }

  if (type === "IntentRequest") {
    if (intentName === "AskIntent" || intentName === "AMAZON.SearchQuery") {
      const rawQuery = slotValue(request?.intent?.slots, "query");
      if (!rawQuery) {
        return alexaSpeech(SPEECH.ackEmptyQuery, {
          endSession: false,
          reprompt: SPEECH.ackEmptyQuery,
        });
      }

      const routed = routeVoiceQuery(rawQuery, config.bots);
      if (!routed.query) {
        return alexaSpeech(SPEECH.ackEmptyQuery, {
          endSession: false,
          reprompt: SPEECH.ackEmptyQuery,
        });
      }

      return wakeBot(
        config,
        routed.bot,
        routed.query,
        request?.requestId ?? "unknown",
        request?.timestamp ?? new Date().toISOString(),
        waitUntil,
      );
    }

    if (intentName === "PlayRobotAudioIntent") {
      const spoken = slotValue(request?.intent?.slots, "query");
      return playFromBridge(config, spoken);
    }

    if (
      intentName === "AMAZON.PauseIntent" ||
      intentName === "AMAZON.StopIntent" ||
      intentName === "AMAZON.CancelIntent"
    ) {
      return stopResponse();
    }

    if (intentName === "AMAZON.ResumeIntent") {
      return resumePlayback(config, envelope);
    }

    if (intentName === "AMAZON.HelpIntent") {
      return alexaSpeech(SPEECH.help, {
        endSession: false,
        reprompt: SPEECH.help,
      });
    }

    if (intentName === "AMAZON.FallbackIntent") {
      return alexaSpeech(SPEECH.fallback, {
        endSession: false,
        reprompt: SPEECH.help,
      });
    }

    if (intentName === "AMAZON.NavigateHomeIntent") {
      return alexaSpeech(SPEECH.welcome, {
        endSession: false,
        reprompt: SPEECH.help,
      });
    }

    return alexaSpeech(SPEECH.fallback, {
      endSession: false,
      reprompt: SPEECH.help,
    });
  }

  return alexaSpeech(SPEECH.fallback, {
    endSession: false,
    reprompt: SPEECH.help,
  });
}

export async function handleHttpRequest(
  request: Request,
  config: AppConfig,
  waitUntil?: WaitUntil,
): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "") || "/";

  console.log("[req]", {
    method: request.method,
    url: request.url,
    path,
    hasSignature256: Boolean(
      request.headers.get("signature-256") ??
        request.headers.get("Signature-256"),
    ),
    hasSignatureCertChainUrl: Boolean(
      request.headers.get("signaturecertchainurl") ??
        request.headers.get("SignatureCertChainUrl"),
    ),
    contentType: request.headers.get("content-type"),
    userAgent: request.headers.get("user-agent"),
    cfRay: request.headers.get("cf-ray"),
  });

  if (request.method === "GET" && (path === "/health" || path === "/healthz")) {
    return jsonResponse(200, healthBody(config));
  }

  if (request.method === "POST" && (path === "/alexa" || path === "/")) {
    if (skillIdMisconfigured(config)) {
      console.error(
        "[config] SKILL_APPLICATION_ID missing in production; rejecting all /alexa requests (fail closed)",
      );
      return jsonResponse(400, { error: "skill_id_not_configured" });
    }

    try {
      const rawBody = await request.text();
      console.log("[alexa] POST body", {
        bodyLength: rawBody.length,
        path,
      });

      if (!config.skipVerify) {
        await verifyAlexaRequest(rawBody, request.headers);
      }

      let envelope: AlexaEnvelope;
      try {
        envelope = JSON.parse(rawBody) as AlexaEnvelope;
      } catch {
        return jsonResponse(400, { error: "invalid_json" });
      }

      if (!applicationIdAllowed(config, envelope)) {
        const got = envelopeApplicationId(envelope);
        console.warn("[skill-id] rejected", {
          hasApplicationId: Boolean(got),
          requestType: envelope.request?.type ?? null,
        });
        return jsonResponse(400, { error: "invalid_application_id" });
      }

      const out = await handleAlexaEnvelope(config, envelope, waitUntil);
      const serialized = JSON.stringify(out);
      console.log("[alexa] response", {
        requestType: envelope.request?.type,
        intentName: envelope.request?.intent?.name,
        bodyLength: serialized.length,
      });
      return jsonResponse(200, out);
    } catch (err) {
      if (err instanceof AlexaVerifyError) {
        console.error("[verify] rejected", err.message);
        return jsonResponse(400, { error: "invalid_alexa_signature" });
      }
      console.error("[alexa] handler error", err);
      return jsonResponse(200, alexaSpeech(SPEECH.ackWakeFailed));
    }
  }

  if (request.method === "POST" && path === "/alexa-groki") {
    if (grokiSkillIdMisconfigured(config)) {
      console.error(
        "[config] ALEXA_GROKI_SKILL_ID missing in production; rejecting all /alexa-groki requests (fail closed)",
      );
      return jsonResponse(400, { error: "skill_id_not_configured" });
    }

    try {
      const rawBody = await request.text();
      console.log("[alexa-groki] POST body", {
        bodyLength: rawBody.length,
        path,
      });

      if (!config.skipVerify) {
        await verifyAlexaRequest(rawBody, request.headers);
      }

      let envelope: AlexaEnvelope;
      try {
        envelope = JSON.parse(rawBody) as AlexaEnvelope;
      } catch {
        return jsonResponse(400, { error: "invalid_json" });
      }

      if (!grokiApplicationIdAllowed(config, envelopeApplicationId(envelope))) {
        const got = envelopeApplicationId(envelope);
        console.warn("[groki-skill-id] rejected", {
          hasApplicationId: Boolean(got),
          requestType: envelope.request?.type ?? null,
        });
        return jsonResponse(400, { error: "invalid_application_id" });
      }

      const out = await handleGrokiAlexaEnvelope(config, envelope);
      const serialized = JSON.stringify(out);
      console.log("[alexa-groki] response", {
        requestType: envelope.request?.type,
        intentName: envelope.request?.intent?.name,
        bodyLength: serialized.length,
      });
      return jsonResponse(200, out);
    } catch (err) {
      if (err instanceof AlexaVerifyError) {
        console.error("[verify] rejected", err.message);
        return jsonResponse(400, { error: "invalid_alexa_signature" });
      }
      console.error("[alexa-groki] handler error", err);
      return jsonResponse(200, alexaSpeech(GROKI_SPEECH.bridgeFailed));
    }
  }

  return jsonResponse(404, { error: "not_found" });
}
