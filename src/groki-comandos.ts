export const GROKI_NAME_VARIANTS = [
  "groki",
  "groky",
  "groqui",
  "grokibot",
  "el robot",
] as const;

export const EMOCIONES = [
  "neutral",
  "happy",
  "sad",
  "angry",
  "surprised",
  "thinking",
  "winking",
  "cool",
  "laughing",
  "loving",
  "crying",
  "confused",
  "embarrassed",
  "sleepy",
  "confident",
  "delicious",
  "kiss",
  "relaxed",
  "shocked",
  "silly",
] as const;

export type GrokiEmocion = (typeof EMOCIONES)[number];

export type GrokiAccion =
  | "saludar"
  | "bailar"
  | "sentarse"
  | "foto"
  | "dormir"
  | "despertar"
  | "mision";

export type GrokiCommand =
  | { kind: "jukebox"; query: string }
  | { kind: "cuento"; query: string }
  | { kind: "accion"; accion: GrokiAccion }
  | { kind: "cara"; emocion: GrokiEmocion }
  | { kind: "cara-desconocida" }
  | { kind: "unrecognized" };

const FACE_TO_EMOCION: Record<string, GrokiEmocion> = {
  neutral: "neutral",
  feliz: "happy",
  contento: "happy",
  triste: "sad",
  enojado: "angry",
  sorprendido: "surprised",
  pensando: "thinking",
  guino: "winking",
  cool: "cool",
  riendo: "laughing",
  amor: "loving",
  carinoso: "loving",
  llorando: "crying",
  confundido: "confused",
  verguenza: "embarrassed",
  avergonzado: "embarrassed",
  sueno: "sleepy",
  dormido: "sleepy",
  seguro: "confident",
  rico: "delicious",
  beso: "kiss",
  relajado: "relaxed",
  susto: "shocked",
  asustado: "shocked",
  tonto: "silly",
  gracioso: "silly",
};

const NAME_PATTERN = GROKI_NAME_VARIANTS.map((name) =>
  name.replace(/\s+/g, "\\s+"),
).join("|");

export function foldSpoken(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function emocionFromSpanish(face: string): GrokiEmocion | undefined {
  const folded = foldSpoken(face).replace(/^(cara\s+(de\s+)?)/, "");
  return FACE_TO_EMOCION[folded];
}

function mentionsCuento(folded: string): boolean {
  return /\bcuento\b/.test(folded);
}

function isJukebox(folded: string): boolean {
  if (mentionsCuento(folded)) return false;
  return (
    /\bpon(er)?\s+(la\s+)?cancion\b/.test(folded) ||
    /\bpon(er)?\s+mi\s+ultima\s+cancion\b/.test(folded) ||
    /\bpon(er)?\s+(la\s+)?musica\b/.test(folded) ||
    /\bpon(er)?\s+una\s+cancion\s+de\s+/.test(folded) ||
    new RegExp(`\\bpon(er)?\\s+una\\s+cancion\\s+de\\s+(${NAME_PATTERN})\\b`).test(
      folded,
    )
  );
}

function extractFace(folded: string): string | undefined {
  const match = folded.match(
    /\b(?:ponga|pon|poner|ponerle)\s+cara(?:\s+de)?\s+(.+)$/,
  );
  if (match?.[1]) return match[1].trim();
  const short = folded.match(/\bcara(?:\s+de)?\s+(.+)$/);
  if (short?.[1] && /\b(ponga|pon|poner)\b/.test(folded)) return short[1].trim();
  return undefined;
}

export function parseGrokiCommand(spoken: string): GrokiCommand {
  const folded = foldSpoken(spoken);
  if (!folded) return { kind: "unrecognized" };

  if (
    folded === "hora de dormir" ||
    new RegExp(`^(?:${NAME_PATTERN})\\s+a\\s+dormir$`).test(folded) ||
    new RegExp(`\\b(?:${NAME_PATTERN})\\s+a\\s+dormir\\b`).test(folded)
  ) {
    return { kind: "accion", accion: "dormir" };
  }

  if (
    folded === "buenos dias" ||
    new RegExp(`^buenos dias(?:\\s+(?:${NAME_PATTERN}))?$`).test(folded) ||
    new RegExp(`\\bdespierta(?:\\s+a)?\\s+(?:${NAME_PATTERN})\\b`).test(folded) ||
    folded === "rutina de despertar"
  ) {
    return { kind: "accion", accion: "despertar" };
  }

  if (/\bmodo mision\b/.test(folded) || /\bmision espia\b/.test(folded)) {
    return { kind: "accion", accion: "mision" };
  }

  const faceSpoken = extractFace(folded);
  if (faceSpoken !== undefined || /\b(?:ponga|pon|poner)\s+cara\b/.test(folded)) {
    const emocion = faceSpoken ? emocionFromSpanish(faceSpoken) : undefined;
    if (!emocion) return { kind: "cara-desconocida" };
    return { kind: "cara", emocion };
  }

  if (/\bsaque una foto\b/.test(folded) || /\bsaca(?:r)? una foto\b/.test(folded) || /\bfoto\b/.test(folded) && /\b(?:dile|que)\b/.test(folded)) {
    return { kind: "accion", accion: "foto" };
  }

  if (/\bse siente\b/.test(folded) || /\bsientate\b/.test(folded) || /\bsentarse\b/.test(folded)) {
    return { kind: "accion", accion: "sentarse" };
  }

  if (/\bsalude\b/.test(folded) || /\bsaludar\b/.test(folded) || /\bsaluda\b/.test(folded)) {
    return { kind: "accion", accion: "saludar" };
  }

  if (/\bbaile\b/.test(folded) || /\bbailar\b/.test(folded) || /\bbaila\b/.test(folded)) {
    return { kind: "accion", accion: "bailar" };
  }

  if (mentionsCuento(folded)) {
    return { kind: "cuento", query: spoken.trim() };
  }

  if (isJukebox(folded)) {
    return { kind: "jukebox", query: spoken.trim() };
  }

  return { kind: "unrecognized" };
}
