/**
 * One JSON call to Gemini, shared by the note reader and the note-aware chooser.
 *
 * GEMINI_MODEL may list fallbacks ("primary, backup"); each is tried in turn so an
 * overloaded primary doesn't block the user. Output is constrained by a JSON schema.
 */
import { GoogleGenAI } from "@google/genai";

export interface GeminiOptions {
  apiKey?: string;
  model?: string;
  timeoutMs?: number;
}

/** Always tried after GEMINI_MODEL's list. */
const DEFAULT_MODELS = ["gemini-3.5-flash-lite", "gemini-3.8-flash"];
/** Waits before each retry of an overloaded model: Gemini's 503 spikes usually pass within seconds. */
const RETRY_WAITS_MS = [1_000, 2_500];

export const geminiKey =(opts: GeminiOptions = {}) => opts.apiKey ?? process.env.GEMINI_API_KEY ?? process.env.AI_PROVIDER_API_KEY;

export async function generateJson(
  system: string, prompt: string, schema: object, opts: GeminiOptions & { temperature?: number } = {},
): Promise<Record<string, unknown>> {
  const apiKey = geminiKey(opts);
  if (!apiKey) throw new Error("no Gemini API key");
  const ai = new GoogleGenAI({ apiKey });
  // The configured models first, then the defaults as backups, so one overloaded model never blocks the student.
  const listed = (opts.model ?? process.env.GEMINI_MODEL ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  const models = [...new Set([...listed, ...DEFAULT_MODELS])];
  let res;
  let lastErr: unknown;
  outer: for (const model of models) {
    for (let attempt = 0; attempt < RETRY_WAITS_MS.length + 1; attempt++) {
      if (attempt > 0) await new Promise((r) => setTimeout(r, RETRY_WAITS_MS[attempt - 1] * (0.75 + Math.random() / 2)));
      try {
        res = await ai.models.generateContent({
          model,
          contents: [{ role: "user", parts: [{ text: prompt }] }],
          config: {
            systemInstruction: system,
            responseMimeType: "application/json",
            responseJsonSchema: schema,
            temperature: opts.temperature ?? 0,
            abortSignal: AbortSignal.timeout(opts.timeoutMs ?? 10_000),
          },
        });
        break outer;
      } catch (err) {
        lastErr = err;
        // Retry only overload (429/5xx). A timeout or a bad request moves on to the next model.
        const status = (err as { status?: number })?.status ?? 0;
        if (!(status === 429 || status >= 500)) break;
        // A spent quota won't come back in seconds; retrying only burns requests. Try the next model.
        if (status === 429 && /quota/i.test(String((err as Error)?.message))) break;
      }
    }
  }
  if (!res) throw lastErr;
  return JSON.parse(res.text ?? "{}") as Record<string, unknown>;
}
