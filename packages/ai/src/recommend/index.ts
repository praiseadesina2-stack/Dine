/**
 * Dine meal recommender. The bot gathers button answers (and an optional note)
 * into a RecommendRequest and calls recommend().
 */
import { chooseWithNote } from "./choose.js";
import { runEngine, type EngineOptions } from "./engine.js";
import { geminiKey } from "./gemini.js";
import { parseNote, type NoteOptions } from "./note.js";
import type { RecommendRequest, RecommendResult } from "./types.js";

export * from "./types.js";
export { ALLERGENS, COMPONENTS, type Allergen } from "./knowledge.js";
export { loadPrimeMenu, type PrimeMenu, type PrimeVendor, type PrimeItem } from "./menu.js";
export { parseNote, parseNoteRules } from "./note.js";
export { runEngine } from "./engine.js";
export { formatEatNowMessage, formatTimetableMessages } from "./format.js";

export type RecommendOptions = EngineOptions & NoteOptions;

/** Shown when the model could not choose, so the student knows their note was not used for these picks. */
export const AI_BUSY = "Our AI is busy right now, so these picks don't fully use your note yet. Tap 🎲 to try again in a moment.";

/**
 * Hard restrictions in the note (allergies, refused foods, pork...) are read first and
 * enforced by the engine. When there is a note and a model key, the model then reads
 * the note and chooses among the engine's safe candidates; if that call fails, the
 * engine's own picks are returned, so the student always gets an answer.
 */
export async function recommend(req: RecommendRequest, opts: RecommendOptions = {}): Promise<RecommendResult> {
  const note = await parseNote(req.note, opts);
  const base = { ...runEngine(req, note, opts), chosenBy: "engine" as const };
  if (!req.note?.trim() || opts.useModel === false || !geminiKey(opts)) return base;
  try {
    return await chooseWithNote(req, note, base, opts);
  } catch (err) {
    if (opts.onModelError) opts.onModelError("choose", err);
    else console.warn("[recommend] model chooser failed, using engine picks:", (err as Error)?.message ?? err);
    // Say so plainly rather than pretend the note was used.
    return {
      ...base,
      notices: [AI_BUSY, ...base.notices.filter((n) => !n.startsWith("Couldn't apply from your note"))],
    };
  }
}

/**
 * Convenience alias for timetable recommendations covering a full week or set of days.
 */
export async function planWeek(
  req: Omit<RecommendRequest, "mode"> & { mode?: "timetable" },
  opts: RecommendOptions = {}
): Promise<RecommendResult> {
  return recommend(
    {
      ...req,
      mode: "timetable",
      days: req.days && req.days.length > 0 ? req.days : ["mon", "tue", "wed", "thu", "fri", "sat", "sun"],
    },
    opts
  );
}

