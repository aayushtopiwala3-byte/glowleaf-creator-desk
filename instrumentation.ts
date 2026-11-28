// Startup checks: log missing configuration and an invalid model loudly (they also show as red banners).

export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { envProblems } = await import("./lib/env");
  const { resolveModel } = await import("./lib/ai/model");
  const problems = envProblems();
  if (problems.length) console.error(`[startup] Configuration problems:\n - ${problems.join("\n - ")}`);
  try {
    console.log(`[startup] Gemini model: ${resolveModel()}`);
  } catch (e) {
    console.error(`[startup] ${(e as Error).message}`);
  }
}
