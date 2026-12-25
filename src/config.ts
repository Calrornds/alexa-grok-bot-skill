export type BotTarget = {
  id: string;
  displayName: string;
  aliases: string[];
  url: string | undefined;
  key: string | undefined;
};

export type VoiceMonkeyConfig = {
  url: string;
  token: string;
  device: string;
};

export type RobotBridgeConfig = {
  url: string;
  token: string | undefined;
  cfAccessClientId: string | undefined;
  cfAccessClientSecret: string | undefined;
};

export type AppConfig = {
  port: number;
  nodeEnv: string;
  skipVerify: boolean;
  skillApplicationId: string | undefined;
  alexaGrokiSkillId: string | undefined;
  bots: BotTarget[];
  mockCos: boolean;
  cosWebhookTimeoutMs: number;
  robotBridge: RobotBridgeConfig | undefined;
  voiceMonkey: VoiceMonkeyConfig | undefined;
};

export type EnvMap = Record<string, string | undefined>;

const RESERVED_WEBHOOK_PREFIXES = new Set(["COS", "BOT"]);

function truthy(value: string | undefined): boolean {
  if (!value) return false;
  return ["1", "true", "yes", "on"].includes(value.toLowerCase());
}

function botIdFromName(name: string): string {
  return name
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "");
}

function envPrefixFromId(id: string): string {
  return id.replace(/[^a-z0-9]+/gi, "_").toUpperCase();
}

function displayNameFromId(id: string): string {
  if (id === "chief") return "Chief";
  if (id === "linxis") return "Linxis";
  return id.charAt(0).toUpperCase() + id.slice(1);
}

function readBot(
  env: EnvMap,
  id: string,
  displayName: string,
  aliases: string[],
  urlKeys: string[],
  keyKeys: string[],
): BotTarget {
  let url: string | undefined;
  for (const key of urlKeys) {
    if (env[key]) {
      url = env[key];
      break;
    }
  }
  let key: string | undefined;
  for (const name of keyKeys) {
    if (env[name]) {
      key = env[name];
      break;
    }
  }
  return { id, displayName, aliases, url, key };
}

function parseBotWebhooksJson(raw: string | undefined): BotTarget[] {
  if (!raw) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    throw new Error("Invalid BOT_WEBHOOKS_JSON");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Invalid BOT_WEBHOOKS_JSON");
  }
  const bots: BotTarget[] = [];
  for (const [name, value] of Object.entries(parsed as Record<string, unknown>)) {
    const id = botIdFromName(name);
    if (!id) continue;
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      throw new Error("Invalid BOT_WEBHOOKS_JSON");
    }
    const record = value as Record<string, unknown>;
    const url = typeof record.url === "string" && record.url ? record.url : undefined;
    const key = typeof record.key === "string" && record.key ? record.key : undefined;
    const aliases = Array.isArray(record.aliases)
      ? record.aliases.filter((item): item is string => typeof item === "string")
      : [];
    bots.push({
      id,
      displayName: name.trim() || displayNameFromId(id),
      aliases,
      url,
      key,
    });
  }
  return bots;
}

function botsFromPrefixedEnv(env: EnvMap): BotTarget[] {
  const bots: BotTarget[] = [];
  for (const [key, value] of Object.entries(env)) {
    const match = /^([A-Z][A-Z0-9_]*)_WEBHOOK_URL$/.exec(key);
    if (!match || !value) continue;
    const prefix = match[1]!;
    if (RESERVED_WEBHOOK_PREFIXES.has(prefix)) continue;
    const id = botIdFromName(prefix);
    if (!id) continue;
    bots.push({
      id,
      displayName: displayNameFromId(id),
      aliases: [],
      url: value,
      key: env[`${prefix}_WEBHOOK_KEY`] || undefined,
    });
  }
  return bots;
}

function mergeBot(into: Map<string, BotTarget>, bot: BotTarget): void {
  const existing = into.get(bot.id);
  if (!existing) {
    into.set(bot.id, bot);
    return;
  }
  into.set(bot.id, {
    id: bot.id,
    displayName: existing.displayName || bot.displayName,
    aliases: [...new Set([...existing.aliases, ...bot.aliases])],
    url: existing.url ?? bot.url,
    key: existing.key ?? bot.key,
  });
}

export function loadBots(env: EnvMap): BotTarget[] {
  const byId = new Map<string, BotTarget>();
  mergeBot(
    byId,
    readBot(
      env,
      "chief",
      "Chief",
      ["chief"],
      ["CHIEF_WEBHOOK_URL", "COS_WEBHOOK_URL"],
      ["CHIEF_WEBHOOK_KEY", "COS_WEBHOOK_KEY"],
    ),
  );
  mergeBot(
    byId,
    readBot(
      env,
      "linxis",
      "Linxis",
      ["linxis", "lingxis"],
      ["LINXIS_WEBHOOK_URL"],
      ["LINXIS_WEBHOOK_KEY"],
    ),
  );
  for (const bot of botsFromPrefixedEnv(env)) mergeBot(byId, bot);
  for (const bot of parseBotWebhooksJson(env.BOT_WEBHOOKS_JSON)) mergeBot(byId, bot);

  const linxis = byId.get("linxis");
  if (linxis && !linxis.aliases.includes("lingxis")) {
    linxis.aliases.push("lingxis");
  }
  return [...byId.values()];
}

function loadRobotBridge(env: EnvMap): RobotBridgeConfig | undefined {
  const url = env.ROBOT_BRIDGE_URL;
  if (!url) return undefined;
  return {
    url,
    token: env.ROBOT_BRIDGE_TOKEN || undefined,
    cfAccessClientId: env.CF_ACCESS_CLIENT_ID || undefined,
    cfAccessClientSecret: env.CF_ACCESS_CLIENT_SECRET || undefined,
  };
}

function loadVoiceMonkey(env: EnvMap): VoiceMonkeyConfig | undefined {
  const url = env.VOICE_MONKEY_URL;
  const token = env.VOICE_MONKEY_TOKEN;
  const device = env.VOICE_MONKEY_DEVICE;
  if (!url || !token || !device) return undefined;
  return { url, token, device };
}

export function loadConfig(env: EnvMap = process.env): AppConfig {
  const nodeEnv = env.NODE_ENV ?? "development";
  const skipVerify = truthy(env.DEV_SKIP_VERIFY);

  if (nodeEnv === "production" && skipVerify) {
    throw new Error(
      "DEV_SKIP_VERIFY must not be enabled in production (fail closed).",
    );
  }

  const timeoutRaw = env.COS_WEBHOOK_TIMEOUT_MS ?? "6000";
  const cosWebhookTimeoutMs = Number.parseInt(timeoutRaw, 10);
  if (!Number.isFinite(cosWebhookTimeoutMs) || cosWebhookTimeoutMs <= 0) {
    throw new Error(`Invalid COS_WEBHOOK_TIMEOUT_MS: ${timeoutRaw}`);
  }

  const bots = loadBots(env);

  return {
    port: Number.parseInt(env.PORT ?? "43127", 10),
    nodeEnv,
    skipVerify,
    skillApplicationId: env.SKILL_APPLICATION_ID || undefined,
    alexaGrokiSkillId: env.ALEXA_GROKI_SKILL_ID || undefined,
    bots,
    mockCos: truthy(env.MOCK_COS),
    cosWebhookTimeoutMs,
    robotBridge: loadRobotBridge(env),
    voiceMonkey: loadVoiceMonkey(env),
  };
}

export function findBot(config: AppConfig, id: string): BotTarget | undefined {
  return config.bots.find((bot) => bot.id === id);
}
