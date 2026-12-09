import { apiPath } from "@/lib/api-path";
import { PROMPT_DEFINITIONS, type PromptId } from "./definitions";

const STORAGE_KEY = "prompt_overrides";

type PromptOverrides = Partial<Record<PromptId, string>>;

function readOverrides(): PromptOverrides {
  if (typeof window === "undefined") return {};
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as PromptOverrides) : {};
  } catch {
    return {};
  }
}

/** The user's edited prompt, or `undefined` when the default is in use. */
export function getPromptOverride(id: PromptId): string | undefined {
  const value = readOverrides()[id];
  return value?.trim() ? value : undefined;
}

export function savePromptOverride(id: PromptId, text: string): void {
  localStorage.setItem(
    STORAGE_KEY,
    JSON.stringify({ ...readOverrides(), [id]: text })
  );
}

export function clearPromptOverride(id: PromptId): void {
  const overrides = readOverrides();
  delete overrides[id];
  localStorage.setItem(STORAGE_KEY, JSON.stringify(overrides));
}

export async function fetchDefaultPrompt(id: PromptId): Promise<string> {
  const definition = PROMPT_DEFINITIONS.find((entry) => entry.id === id);
  if (!definition) throw new Error(`Unknown prompt "${id}".`);

  const response = await fetch(apiPath(`/prompts/${definition.fileName}`), {
    cache: "no-store",
  });
  if (!response.ok) {
    throw new Error(`Failed to load the default ${definition.title} prompt.`);
  }
  return response.text();
}
