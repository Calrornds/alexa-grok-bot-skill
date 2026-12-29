import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));

type Slot = { name: string; type: string };
type Intent = { name: string; slots?: Slot[]; samples?: string[] };
type InteractionModel = {
  interactionModel: {
    languageModel: {
      intents: Intent[];
      types?: Array<{ name: string }>;
    };
  };
};

const MODEL_PATHS = [
  "skill-package-groki/interactionModels/custom/es-ES.json",
  "skill-package/interactionModels/custom/es-ES.json",
] as const;

function loadModel(relativePath: string): InteractionModel {
  return JSON.parse(
    readFileSync(join(__dirname, "..", relativePath), "utf8"),
  ) as InteractionModel;
}

function slotTypesByName(model: InteractionModel): Map<string, Set<string>> {
  const types = new Map<string, Set<string>>();
  for (const intent of model.interactionModel.languageModel.intents) {
    for (const slot of intent.slots ?? []) {
      const seen = types.get(slot.name) ?? new Set<string>();
      seen.add(slot.type);
      types.set(slot.name, seen);
    }
  }
  return types;
}

function slotNamesWithMultipleTypes(model: InteractionModel): string[] {
  return [...slotTypesByName(model).entries()]
    .filter(([, types]) => types.size > 1)
    .map(([name]) => name)
    .sort();
}

function sampleHasCarrierWord(sample: string): boolean {
  const withoutSlots = sample.replace(/\{[^}]+\}/g, " ");
  return /[^\s]/.test(withoutSlots);
}

function searchQuerySamplesWithoutCarrier(model: InteractionModel): string[] {
  const problems: string[] = [];
  for (const intent of model.interactionModel.languageModel.intents) {
    const searchSlots = new Set(
      (intent.slots ?? [])
        .filter((slot) => slot.type === "AMAZON.SearchQuery")
        .map((slot) => slot.name),
    );
    if (searchSlots.size === 0) continue;
    for (const sample of intent.samples ?? []) {
      const usedSearchSlots = [...searchSlots].filter((name) =>
        sample.includes(`{${name}}`),
      );
      if (usedSearchSlots.length === 0) continue;
      if (!sampleHasCarrierWord(sample)) {
        problems.push(`${intent.name}: ${sample}`);
      }
    }
  }
  return problems;
}

describe("interaction model slot rules", () => {
  it("fails when the same slot name has two types", () => {
    const broken: InteractionModel = {
      interactionModel: {
        languageModel: {
          intents: [
            {
              name: "One",
              slots: [{ name: "query", type: "AMAZON.SearchQuery" }],
              samples: ["pregunta {query}"],
            },
            {
              name: "Two",
              slots: [{ name: "query", type: "RESPUESTA_GROKI" }],
              samples: ["{query}"],
            },
          ],
        },
      },
    };
    expect(slotNamesWithMultipleTypes(broken)).toEqual(["query"]);
  });

  it("fails when an AMAZON.SearchQuery sample has no carrier phrase", () => {
    const broken: InteractionModel = {
      interactionModel: {
        languageModel: {
          intents: [
            {
              name: "Ask",
              slots: [{ name: "query", type: "AMAZON.SearchQuery" }],
              samples: ["{query}"],
            },
          ],
        },
      },
    };
    expect(searchQuerySamplesWithoutCarrier(broken)).toEqual(["Ask: {query}"]);
  });

  it("allows a custom-type sample that is only the slot", () => {
    const compiled: InteractionModel = {
      interactionModel: {
        languageModel: {
          intents: [
            {
              name: "GrokiCaptureIntent",
              slots: [{ name: "SearchQuery", type: "RESPUESTA_GROKI" }],
              samples: ["{SearchQuery}"],
            },
          ],
        },
      },
    };
    expect(slotNamesWithMultipleTypes(compiled)).toEqual([]);
    expect(searchQuerySamplesWithoutCarrier(compiled)).toEqual([]);
  });

  it.each(MODEL_PATHS)("%s has one type per slot name", (relativePath) => {
    expect(slotNamesWithMultipleTypes(loadModel(relativePath))).toEqual([]);
  });

  it.each(MODEL_PATHS)(
    "%s gives every AMAZON.SearchQuery sample a carrier phrase",
    (relativePath) => {
      expect(searchQuerySamplesWithoutCarrier(loadModel(relativePath))).toEqual(
        [],
      );
    },
  );

  it("Groki model includes conversation, yes, and no intents", () => {
    const model = loadModel(
      "skill-package-groki/interactionModels/custom/es-ES.json",
    );
    const names = model.interactionModel.languageModel.intents.map(
      (intent) => intent.name,
    );
    expect(names).toContain("GrokiConversarIntent");
    expect(names).toContain("AMAZON.YesIntent");
    expect(names).toContain("AMAZON.NoIntent");
  });
});
