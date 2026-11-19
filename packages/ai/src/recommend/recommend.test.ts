import assert from "node:assert/strict";
import { test } from "node:test";
import { CAMPUS_TEMPLATES, unitPrices } from "./campus.js";
import { chooseWithNote, type ChooseOptions } from "./choose.js";
import { candidatePools, runEngine, type EngineOptions } from "./engine.js";
import { formatEatNowMessage, formatTimetableMessages } from "./format.js";
import { COMPONENTS } from "./knowledge.js";
import { loadPrimeMenu } from "./menu.js";
import { parseNoteRules } from "./note.js";
import { parseItem } from "./profile.js";
import { EMPTY_NOTE, type MealSuggestion, type NoteConstraints, type RecommendRequest } from "./types.js";

const menu = loadPrimeMenu();
const at = (hhmm: string) => new Date(`2026-11-10T${hhmm}:00+01:00`);
const LUNCH = at("13:00"), EVENING = at("19:30"), MORNING = at("08:00");
const note = (n: Partial<NoteConstraints> = {}): NoteConstraints => ({ ...structuredClone(EMPTY_NOTE), ...n });
const now = (r: Partial<RecommendRequest>, n = note(), opts: EngineOptions = {}) => {
  const res = runEngine({ mode: "now", budgetPerMeal: 2500, ...r }, n, { menu, now: EVENING, ...opts });
  assert.equal(res.mode, "now");
  return res.mode === "now" ? res : (null as never);
};
const timetable = (r: Partial<RecommendRequest>, n = note()) => {
  const res = runEngine({ mode: "timetable", days: ["mon", "tue", "wed"], mealsPerDay: 3, budgetPerMeal: 2500, ...r }, n, { menu });
  assert.equal(res.mode, "timetable");
  return res.mode === "timetable" ? res : (null as never);
};
const primePrice = (vendorId: string, name: string) => menu.vendors.find((v) => v.id === vendorId)!.items.find((i) => i.name === name)?.price;
const label = (o: MealSuggestion) => `${o.name}: ${o.items.map((i) => i.name).join(" + ")}`;

test("every Prime item is understood", () => {
  for (const v of menu.vendors) for (const i of v.items) assert.notEqual(parseItem(v.name, i.name, i.price).role, "unknown", `${v.name}: ${i.name}`);
});

test("every campus template uses known foods with a price", () => {
  const prices = unitPrices(menu);
  for (const t of CAMPUS_TEMPLATES) for (const u of t.parts) {
    assert.ok(COMPONENTS[u.component], `${t.id}: ${u.component}`);
    assert.ok(prices[u.component] > 0, `${t.id}: no price for ${u.component}`);
  }
});

test("shared foods take Prime's price; akara is ₦100", () => {
  const p = unitPrices(menu);
  assert.equal(p.akara, 100);
  assert.equal(p.beef, 200);
  assert.equal(p.egg, 300);
  assert.equal(p.plantain_fried, 200);
});

test("only Prime meals are labelled orderable; campus meals carry no label or vendor", () => {
  for (const o of now({ goals: ["protein_rich"] }).options) {
    if (o.orderable) {
      assert.equal(o.orderLabel, "Order on Dine");
      assert.ok(o.vendorId && o.vendorName);
      for (const i of o.items) assert.equal(i.price, primePrice(o.vendorId!, i.name), `${o.vendorName}: ${i.name}`);
    } else {
      assert.equal(o.orderLabel, undefined);
      assert.equal(o.vendorId, undefined);
      assert.equal(o.vendorName, undefined);
      assert.equal(o.totalPrice, undefined);
      assert.ok(o.items.every((i) => i.price === undefined), "campus items carry no price or quantity");
      assert.ok(!/\d/.test(o.name), o.name);
    }
  }
});

test("Prime meals stay within the per-meal budget and totals add up", () => {
  for (const budget of [800, 1500, 2500, 4000]) {
    for (const o of now({ budgetPerMeal: budget, goals: ["protein_rich"] }).options.filter((x) => x.orderable)) {
      assert.ok(o.totalPrice! <= budget, label(o));
      assert.equal(o.totalPrice, o.items.reduce((s, i) => s + i.price!, 0));
    }
  }
});

test("campus meals are sized to the budget (a bigger budget means more food)", () => {
  const kcal = (budget: number) => {
    // Exclude every other campus meal so rice and beans is the one returned (no Prime at lunch).
    const others = CAMPUS_TEMPLATES.filter((t) => t.id !== "rice_beans").map((t) => `campus|${t.id}`);
    const o = now({ budgetPerMeal: budget, cravings: ["filling"], excludeMealKeys: others }, note(), { now: LUNCH }).options.find((x) => x.key === "campus|rice_beans");
    return o?.estimates.kcal ?? 0;
  };
  assert.ok(kcal(3000) > kcal(1200) && kcal(1200) > 0);
});

test("Prime is never suggested outside its evening hours", () => {
  for (const time of [MORNING, LUNCH]) assert.ok(now({ goals: ["protein_rich"] }, note(), { now: time }).options.every((o) => !o.orderable));
});

test("in the evening a suitable Prime meal is included", () => {
  const opts = now({ budgetPerMeal: 3000, goals: ["protein_rich"] }).options;
  assert.ok(opts.some((o) => o.orderable));
});

test("an unsuitable Prime meal is not forced in", () => {
  // Vegetarian and dairy-free leaves Prime with only boli and chips, far behind beans and moi moi for protein.
  const opts = now({ budgetPerMeal: 2500, goals: ["protein_rich"] }, note({ vegetarian: true, excludeAllergens: ["dairy"] })).options;
  assert.ok(opts.length > 0 && opts.every((o) => !o.orderable), opts.map(label).join(" | "));
});

test("live vendor status overrides the crawl snapshot", () => {
  const opts = now({ budgetPerMeal: 3000, goals: ["protein_rich"] }, note(), { isVendorOpen: (id) => id === "slash_shawarma" }).options;
  for (const o of opts.filter((x) => x.orderable)) assert.equal(o.vendorId, "slash_shawarma");
});

test("sweet craving returns sweet food, morning and evening", () => {
  for (const time of [MORNING, EVENING])
    for (const o of now({ budgetPerMeal: 1500, cravings: ["sweet"] }, note(), { now: time }).options) assert.ok(o.reasons.includes("Sweet"), label(o));
});

test("protein goal ranks protein above a sweet craving", () => {
  const avg = (os: MealSuggestion[]) => os.reduce((s, o) => s + o.estimates.proteinG, 0) / os.length;
  assert.ok(avg(now({ goals: ["protein_rich"] }).options) > avg(now({ cravings: ["sweet"] }).options));
});

test("allergen and food exclusions are hard filters for both kinds of meal", () => {
  const res = now({ budgetPerMeal: 4000, goals: ["protein_rich"] }, note({ excludeAllergens: ["groundnut", "egg", "fish"], excludeComponents: ["sausage", "beef"] }));
  assert.ok(res.options.length > 0);
  for (const o of res.options) {
    assert.ok(!o.warnings.join(" ").match(/groundnut|egg|fish/), label(o));
    assert.ok(!o.items.some((i) => /sausage|beef|fish|egg/i.test(i.name)), label(o));
  }
});

test("mild note excludes hot food", () => {
  for (const o of now({ cravings: ["filling"] }, note({ maxHeat: 1 })).options) assert.ok(o.estimates.heat <= 1, label(o));
});

test("rerolling with excludeMealKeys gives new picks", () => {
  const first = now({ goals: ["protein_rich"] }).options;
  const second = now({ goals: ["protein_rich"], excludeMealKeys: first.map((o) => o.key) }).options;
  for (const o of second) assert.ok(!first.some((f) => f.key === o.key));
});

test("impossible budget returns no options and says why", () => {
  const res = now({ budgetPerMeal: 50 });
  assert.equal(res.options.length, 0);
  assert.ok(res.notices.some((n) => n.includes("Nothing fits")));
});

test("timetable: days x slots, no repeats, Prime only at dinner", () => {
  const res = timetable({ goals: ["protein_rich"] });
  assert.deepEqual(res.days.map((d) => d.day), ["mon", "tue", "wed"]);
  const picks = res.days.flatMap((d) => d.meals.map((m) => m.pick!));
  assert.equal(picks.length, 9);
  assert.equal(new Set(picks.map((p) => p.key)).size, 9, "no meal repeats");
  for (const d of res.days) {
    assert.deepEqual(d.meals.map((m) => m.slot), ["breakfast", "lunch", "dinner"]);
    for (const m of d.meals.filter((x) => x.slot !== "dinner")) {
      assert.ok(!m.pick!.orderable && m.alternatives.every((a) => !a.orderable), `${d.day} ${m.slot}`);
    }
  }
  assert.ok(res.days.some((d) => d.meals.find((m) => m.slot === "dinner")!.pick!.orderable), "a suitable Prime dinner is used");
});

test("meals per day maps to slots", () => {
  for (const [n, slots] of [[1, ["dinner"]], [2, ["lunch", "dinner"]]] as const) {
    const res = timetable({ days: ["fri"], mealsPerDay: n, budgetPerMeal: 2000 });
    assert.deepEqual(res.days[0].meals.map((m) => m.slot), slots);
  }
});

test("no fried food: the reader catches it and the engine removes every fried meal", () => {
  for (const text of ["no fried foods", "nothing fried please", "I don't eat fried things", "avoid fries"]) {
    assert.deepEqual(parseNoteRules(text, menu).excludePrep, ["fried"], text);
  }
  assert.deepEqual(parseNoteRules("I love fried yam", menu).excludePrep, [], "liking fried food is not a restriction");

  const FRIED = /fried|fries|chips|yamarita|burrito|dodo|puff|akara/i;
  const noFried = note({ excludePrep: ["fried"] });
  const res = timetable({ mealsPerDay: 1 }, noFried);
  const evening = now({}, noFried);
  const shown = [
    ...res.days.flatMap((d) => d.meals.flatMap((m) => [m.pick!, ...m.alternatives])),
    ...evening.options,
  ];
  assert.ok(shown.length > 0, "something still fits");
  for (const m of shown) assert.doesNotMatch(label(m), FRIED, label(m));

  // Without the note, fried meals (yamarita, burritos) are in the running.
  const all = timetable({ mealsPerDay: 1, days: ["mon", "tue", "wed", "thu", "fri"] });
  assert.ok(all.days.some((d) => FRIED.test(label(d.meals[0].pick!))));
});

test("note keyword reader", () => {
  const n = parseNoteRules("I'm allergic to groundnut. No sausage please, not too spicy, and I love chicken. Deliver by 7pm", menu);
  assert.deepEqual(n.excludeAllergens, ["groundnut"]);
  assert.ok(n.excludeComponents.includes("sausage"));
  assert.equal(n.maxHeat, 1);
  assert.ok(n.preferComponents.includes("chicken"));
  assert.deepEqual(n.unhandled, ["deliver by 7pm"]);
  assert.equal(parseNoteRules("nothing else, thanks", menu).unhandled.length, 0);
  assert.ok(parseNoteRules("I'm muslim so no pork", menu).noPork);
  assert.ok(parseNoteRules("not slash shawarma", menu).excludeVendors.includes("slash_shawarma"));
  const nothingFrom = parseNoteRules("nothing from Slash Shawarma", menu);
  assert.ok(nothingFrom.excludeVendors.includes("slash_shawarma") && !nothingFrom.preferVendors.length);
  assert.deepEqual(parseNoteRules("I'd like fish", menu).preferComponents.sort(), ["fish", "fish_roasted"]);
  assert.ok(parseNoteRules("no amala please", menu).excludeComponents.includes("amala"));
});

// ---------------------------------------------------------------- dinner habits

test("akara can be a dinner", () => {
  const pools = candidatePools({ mode: "now", budgetPerMeal: 1500 }, note(), { menu, now: EVENING, primeHours: { from: 23, to: 24 } }, 40);
  assert.ok(pools[0].options.some((o) => /akara/i.test(o.suggestion.name)), "akara offered at dinner");
});

test("swallow is mostly a lunch meal: rare at dinner", () => {
  const res = timetable({ days: ["mon", "tue", "wed", "thu", "fri", "sat", "sun"], mealsPerDay: 2, goals: ["protein_rich"], budgetPerMeal: 2500 });
  const SWALLOW = /\b(eba|amala|pounded yam|fufu|semo)\b/i;
  const dinners = res.days.filter((d) => SWALLOW.test(d.meals.find((m) => m.slot === "dinner")!.pick?.name ?? "")).length;
  const lunches = res.days.filter((d) => SWALLOW.test(d.meals.find((m) => m.slot === "lunch")!.pick?.name ?? "")).length;
  assert.ok(dinners <= 1, `swallow dinners: ${dinners}`);
  assert.ok(lunches >= dinners, `lunch ${lunches} vs dinner ${dinners}`);
});

// ---------------------------------------------------------------- the model chooses from the note

const fake = (answer: (prompt: string) => Record<string, unknown>) =>
  (async (_system: string, prompt: string) => answer(prompt)) as ChooseOptions["generate"];

test("note chooser: the model's picks, in its order, with its reason first", async () => {
  const req: RecommendRequest = { mode: "now", budgetPerMeal: 2500, goals: ["protein_rich"], note: "I want a meal with minimal oil" };
  const opts = { menu, now: EVENING };
  const base = runEngine(req, note(), opts);
  let seen = "";
  const out = await chooseWithNote(req, note(), base, {
    ...opts,
    generate: fake((p) => {
      seen = p;
      return { understood: "Going easy on oil", could_not: [], picks: [{ id: "M9", why: "made up" }, { id: "D3", why: "Boiled, light on oil" }, { id: "D3", why: "dup" }, { id: "d1 | Boli", why: "Roasted, not fried" }] };
    }),
  });
  assert.match(seen, /minimal oil/);
  assert.match(seen, /\(fried, high oil\)/, "the model sees how each part is cooked");
  assert.match(seen, /OIL FLAG: fried, high oil/, "fried meals carry the oil flag");
  assert.match(seen, /\(boiled\)/);
  assert.equal(out.mode, "now");
  if (out.mode !== "now") return;
  assert.equal(out.chosenBy, "model");
  assert.equal(out.noteSummary, "Going easy on oil");
  assert.equal(out.options.length, 2, "unknown and repeated ids are dropped");
  assert.equal(out.options[0].reasons[0], "Boiled, light on oil");
  assert.ok(!out.notices.some((n) => /Couldn't/.test(n)));
});

test("note chooser: candidates respect hard restrictions; gaps fall back to the engine", async () => {
  const n = note({ excludeAllergens: ["fish", "shellfish"] });
  const req: RecommendRequest = { mode: "timetable", days: ["mon", "tue"], mealsPerDay: 2, budgetPerMeal: 2500, note: "no seafood, deliver by 7pm" };
  for (const p of candidatePools(req, n, { menu })) for (const o of p.options) assert.ok(!o.suggestion.warnings.join().includes("fish"), o.suggestion.name);
  const base = runEngine(req, n, { menu });
  const out = await chooseWithNote(req, n, base, {
    menu,
    generate: fake(() => ({ understood: "No seafood", could_not: ["deliver by 7pm"], plan: [
      { day: "mon", slot: "lunch", id: "L2", why: "Fits", alternatives: ["L1", "D1"] },
      { day: "mon", slot: "dinner", id: "L3", why: "wrong slot", alternatives: [] },
      { day: "tue", slot: "lunch", id: "L1", why: "Fits", alternatives: [] },
      { day: "tue", slot: "dinner", id: "D2", why: "Fits", alternatives: [] },
    ] })),
  });
  assert.equal(out.mode, "timetable");
  if (out.mode !== "timetable") return;
  assert.equal(out.days[0].meals[1].pick?.key, base.mode === "timetable" ? base.days[0].meals[1].pick?.key : "", "a lunch id at dinner falls back to the engine");
  assert.ok(out.days[0].meals[0].alternatives.every((a) => a.key !== out.days[0].meals[0].pick?.key));
  assert.ok(out.notices.some((x) => /deliver by 7pm/.test(x)));
});

test("note chooser: a broken model answer is an error, so recommend() keeps the engine's picks", async () => {
  const req: RecommendRequest = { mode: "now", budgetPerMeal: 2500, note: "something light" };
  const base = runEngine(req, note(), { menu, now: EVENING });
  await assert.rejects(chooseWithNote(req, note(), base, { menu, now: EVENING, generate: fake(() => ({ picks: [{ id: "nope" }] })) }));
});

// ---------------------------------------------------------------- Telegram text

test("timetable message: one block per day, split under Telegram's limit", () => {
  const r = timetable({ days: ["mon", "tue", "wed", "thu", "fri", "sat", "sun"], mealsPerDay: 3 });
  const msgs = formatTimetableMessages({ ...r, noteSummary: "Going <easy> on oil" }, 2500);
  for (const m of msgs) assert.ok(m.length <= 4096);
  const all = msgs.join("\n");
  for (const d of ["Monday", "Sunday", "Breakfast", "Dinner"]) assert.ok(all.includes(d), d);
  assert.ok(all.includes("&lt;easy&gt;"), "escaped");
  assert.match(formatEatNowMessage(now({}), 2500), /Your picks/);
});
