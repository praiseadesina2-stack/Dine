/**
 * Try the recommender from the terminal:
 *   pnpm --filter @dine/ai recommend --budget 2500 --goals protein_rich --cravings spicy
 *   pnpm --filter @dine/ai recommend --mode timetable --days mon,tue,wed --meals 3 --budget 2000 --goals healthy
 *   pnpm --filter @dine/ai recommend --budget 2000 --note "allergic to groundnut, no sausage" [--no-model] [--json]
 */
import dotenv from "dotenv";
import path from "path";
import { fileURLToPath } from "url";
import { recommend } from "./index.js";
import type { Craving, Day, Goal, MealSuggestion, RecommendRequest } from "./types.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, "../../../../.env") });

const argv = process.argv.slice(2);
const flag = (name: string) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 ? argv[i + 1] : undefined;
};
const list = <T extends string>(name: string) => (flag(name)?.split(",").map((s) => s.trim()).filter(Boolean) ?? []) as T[];

const req: RecommendRequest = {
  mode: flag("mode") === "timetable" ? "timetable" : "now",
  days: list<Day>("days"),
  mealsPerDay: Number(flag("meals") ?? 3) as 1 | 2 | 3,
  goals: list<Goal>("goals"),
  cravings: list<Craving>("cravings"),
  budgetPerMeal: Number(flag("budget") ?? 2000),
  note: flag("note"),
  seed: Number(flag("seed") ?? 0),
};

const fmt = (m: MealSuggestion, indent = "  ") =>
  [
    `${indent}${m.name}${m.orderable ? `  [${m.orderLabel} · ${m.vendorName}] ₦${m.totalPrice}` : ""}`,
    ...(m.orderable ? [`${indent}  ${m.items.map((i) => `${i.name} ₦${i.price}`).join(" + ")}`] : []),
    ...(m.reasons.length ? [`${indent}  ${m.reasons.join("; ")}`] : []),
    // Allergen "may contain" lines are left out of the display; the allergy filter itself still applies.
    ...m.warnings.filter((w) => !/^may contain/i.test(w)).map((w) => `${indent}  ! ${w}`),
  ].join("\n");

/** Echo what was asked, so the output can be read (or screenshotted) on its own. */
function printRequest() {
  const days = req.days ?? [];
  const goals = req.goals ?? [];
  const cravings = req.cravings ?? [];
  const parts = [
    req.mode === "timetable" ? `Plan: ${days.join(", ") || "all week"}, ${req.mealsPerDay} meal(s) a day` : "Eat now",
    `Budget: ₦${req.budgetPerMeal.toLocaleString("en-NG")} per meal`,
    ...(goals.length ? [`Goals: ${goals.join(", ")}`] : []),
    ...(cravings.length ? [`Cravings: ${cravings.join(", ")}`] : []),
  ];
  console.log("Request");
  for (const p of parts) console.log(`  ${p}`);
  if (req.note) console.log(`  Note: "${req.note}"`);
  console.log();
}

async function main() {
    // --at 19:30 sets the time of day (Lagos) for "now" mode
  const at = flag("at");
  const now = at ? new Date(`2026-11-10T${at.padStart(5, "0")}:00+01:00`) : undefined;
  const modelErrors: string[] = [];
  const onModelError = (stage: string, err: unknown) => {
    const e = err as { status?: number; message?: string };
    modelErrors.push(`${stage === "note" ? "Reading the note" : "Choosing meals"} failed${e?.status ? ` (HTTP ${e.status})` : ""}: ${String(e?.message ?? err).slice(0, 300)}`);
  };
  const result = await recommend(req, { useModel: !argv.includes("--no-model"), now, onModelError });
  if (argv.includes("--json")) return console.log(JSON.stringify(result, null, 2));
  if (result.note.parsedBy !== "none") console.log("Note understood as:", JSON.stringify(result.note), "\n");
  console.log(`Chosen by: ${result.chosenBy ?? "engine"}${result.noteSummary ? ` (${result.noteSummary})` : ""}`);
  if (req.note && result.chosenBy !== "model") console.log("  (the model chooser did not run or failed; see the '! Model' lines at the bottom)");
  console.log();
  printRequest();
  if (result.mode === "now") result.options.forEach((o, i) => console.log(`${i + 1}.\n${fmt(o)}\n`));
  else
    for (const d of result.days) {
      console.log(`== ${d.day}`);
      for (const m of d.meals) console.log(`${m.slot}:\n${m.pick ? fmt(m.pick) : "  (nothing fits)"}\n  alternatives: ${m.alternatives.map((a) => `${a.name}${a.orderable ? " [Dine]" : ""}`).join(" | ") || "none"}`);
      console.log();
    }
  for (const n of result.notices) console.log(`* ${n}`);
  for (const e of modelErrors) console.log(`! Model: ${e}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
