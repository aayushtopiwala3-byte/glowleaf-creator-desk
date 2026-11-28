// Pinned Gemini model. Resolved at build time on 2026-11-29 from https://aistudio.google.com/docs/models:
// newest STABLE Flash (not preview, not lite) = gemini-3.8-flash. Override with GEMINI_MODEL.
// scripts/resolve-model.ts re-checks the live models list with your key.

export const PINNED_MODEL = "gemini-3.8-flash";

export function resolveModel(): string {
  const id = (process.env.GEMINI_MODEL || PINNED_MODEL).trim();
  if (!id.toLowerCase().includes("flash")) {
    throw new Error(`GEMINI_MODEL "${id}" is not a Flash model. This app only runs on Gemini Flash.`);
  }
  return id;
}

export function safeModelId(): string {
  try {
    return resolveModel();
  } catch (e) {
    return `INVALID (${(e as Error).message})`;
  }
}

export const PROMPT_VERSION = "reply-reader-v1";
