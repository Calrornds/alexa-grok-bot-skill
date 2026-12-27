import type { BotTarget } from "./config.js";

export type RoutedQuery = {
  bot: BotTarget;
  query: string;
};

function normalizeAlias(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "");
}

function aliasTable(bots: BotTarget[]): Array<{ alias: string; bot: BotTarget }> {
  const rows: Array<{ alias: string; bot: BotTarget }> = [];
  for (const bot of bots) {
    const names = [bot.displayName, bot.id, ...bot.aliases];
    for (const name of names) {
      const alias = normalizeAlias(name);
      if (alias) rows.push({ alias, bot });
    }
  }
  rows.sort((a, b) => b.alias.length - a.alias.length);
  return rows;
}

export function defaultBot(bots: BotTarget[]): BotTarget {
  const chief = bots.find((bot) => bot.id === "chief");
  if (!chief) {
    throw new Error("Chief bot is required");
  }
  return chief;
}

export function routeVoiceQuery(rawQuery: string, bots: BotTarget[]): RoutedQuery {
  const query = rawQuery.trim();
  const chief = defaultBot(bots);
  const match = /^que\s+([^\s:]+)(?::\s*|\s+|$)(.*)$/i.exec(query);
  if (!match) {
    return { bot: chief, query };
  }
  const spoken = normalizeAlias(match[1] ?? "");
  const rest = (match[2] ?? "").trim();
  const hit = aliasTable(bots).find((row) => row.alias === spoken);
  if (!hit) {
    return { bot: chief, query };
  }
  return { bot: hit.bot, query: rest };
}

const SENSITIVE =
  /\b(salud|medic(?:o|ina|amento)?s?|dinero|banco|familia|rr\.?\s*hh|recursos humanos)\b/i;

function foldAccents(value: string): string {
  return value.normalize("NFD").replace(/\p{M}/gu, "");
}

export function isSensitiveVoiceQuery(query: string): boolean {
  return SENSITIVE.test(foldAccents(query));
}
