/**
 * Telegram messages for recommender results (parse_mode: "HTML").
 * The bot keeps its own buttons; these only build the text.
 */
import type { Day, MealSlot, MealSuggestion, RecommendResult } from "./types.js";

type NowResult = Extract<RecommendResult, { mode: "now" }>;
type TimetableResult = Extract<RecommendResult, { mode: "timetable" }>;

const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const naira = (n: number) => `₦${n.toLocaleString("en-NG")}`;

const DAY_FULL: Record<Day, string> = {
  mon: "Monday", tue: "Tuesday", wed: "Wednesday", thu: "Thursday", fri: "Friday", sat: "Saturday", sun: "Sunday",
};
const SLOT: Record<MealSlot, { icon: string; label: string }> = {
  breakfast: { icon: "🌅", label: "Breakfast" },
  lunch: { icon: "☀️", label: "Lunch" },
  dinner: { icon: "🌙", label: "Dinner" },
};
const NUMBER = ["1️⃣", "2️⃣", "3️⃣"];
const DIVIDER = "┈┈┈┈┈┈┈┈┈┈┈┈";
/** Telegram's limit is 4096; leave room for the HTML tags. */
const MAX_MESSAGE = 3800;

/** The first reason worth showing; the price is already on the card, so the "₦x of your budget" line is skipped. */
const reason = (s: MealSuggestion) => s.reasons.find((r) => !r.includes("₦"));

/** The model's line about the note, or nothing. */
function noteLine(r: RecommendResult): string[] {
  return r.noteSummary ? [`📝 <i>${esc(r.noteSummary)}</i>`, ""] : [];
}

function footer(r: RecommendResult): string[] {
  return r.notices.length ? ["", ...r.notices.map((n) => `<i>ℹ️ ${esc(n)}</i>`)] : [];
}

/** "🛍️ Kilimanjaro · ₦2,300" for Dine meals, "🏫 Campus cafeteria" otherwise. */
function where(s: MealSuggestion): string {
  return s.orderable ? `🛍️ ${esc(s.vendorName ?? "Dine")} · <b>${naira(s.totalPrice ?? 0)}</b>` : "🏫 Campus cafeteria";
}

export function formatEatNowMessage(r: NowResult, budget: number): string {
  const lines = [`🍽️ <b>Your picks</b> · ${naira(budget)} per meal`, "", ...noteLine(r)];
  r.options.forEach((s, i) => {
    lines.push(`${NUMBER[i] ?? `${i + 1}.`} <b>${esc(s.name)}</b>`);
    lines.push(`     ${where(s)}`);
    const why = reason(s);
    if (why) lines.push(`     💡 ${esc(why)}`);
    if (s.warnings[0]) lines.push(`     ⚠️ ${esc(s.warnings[0])}`);
    lines.push("");
  });
  if (lines[lines.length - 1] === "") lines.pop();
  return [...lines, ...footer(r)].join("\n");
}

function dayBlock(day: TimetableResult["days"][number]): string[] {
  const lines = [`<b>${DAY_FULL[day.day]}</b>`];
  for (const m of day.meals) {
    const { icon, label } = SLOT[m.slot];
    if (!m.pick) {
      lines.push(`${icon} ${label}: <i>nothing fits the budget</i>`);
      continue;
    }
    lines.push(`${icon} ${label}: <b>${esc(m.pick.name)}</b>`);
    const why = reason(m.pick);
    const sub = [m.pick.orderable ? where(m.pick) : "", why ? `<i>${esc(why)}</i>` : ""].filter(Boolean);
    if (sub.length) lines.push(`      ${sub.join(" · ")}`);
  }
  return lines;
}

/**
 * The timetable as one message, or one per few days when it would pass Telegram's
 * length limit. Send them in order; put the buttons on the last one.
 */
export function formatTimetableMessages(r: TimetableResult, budget: number): string[] {
  const head = [`📅 <b>Your meal plan</b> · ${naira(budget)} per meal`, "", ...noteLine(r)];
  const orderable = r.days.flatMap((d) => d.meals.map((m) => m.pick).filter((p): p is MealSuggestion => !!p?.orderable));
  const total = orderable.reduce((s, p) => s + (p.totalPrice ?? 0), 0);
  const tail = [
    ...(orderable.length ? ["", `🛍️ ${orderable.length} meal${orderable.length === 1 ? "" : "s"} can be ordered on Dine (${naira(total)}). Tap below to order.`] : []),
    ...footer(r),
  ];

  const blocks = r.days.map((d) => dayBlock(d).join("\n"));
  const messages: string[] = [];
  let current = head.join("\n");
  blocks.forEach((b, i) => {
    const sep = i === 0 ? "\n" : `\n${DIVIDER}\n`;
    if (current.length + sep.length + b.length > MAX_MESSAGE && i > 0) {
      messages.push(current);
      current = b;
    } else current += sep + b;
  });
  const end = tail.length ? `\n${tail.join("\n")}` : "";
  if (current.length + end.length > MAX_MESSAGE) {
    messages.push(current);
    current = end.trim();
  } else current += end;
  messages.push(current);
  return messages;
}
