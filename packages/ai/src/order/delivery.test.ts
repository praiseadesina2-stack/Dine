/**
 * Delivery address: parsing, and the order flow setting Prime's hall and room to the student's.
 * Prime's Change hall / Change room screens have NOT been seen live (19 Nov: only "Deliver to…?"
 * and its three buttons), so the fake below is SYNTHETIC. What these tests pin down is the
 * safety property: delivery is confirmed only when Prime's own screen shows the student's
 * address, and anything else stops the order before payment.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { runCartOrder, type BotButton, type BotScreen, type OrderTarget } from "./prime-flow.js";
import { checkAddress, confirmAddressText, formatAddress, hallKey, normaliseRoom, parseDeliverTo, sameAddress } from "./delivery.js";
import { FakePrime } from "./sim-prime.js";

const shawarma: OrderTarget = { vendorName: "Slash Shawarma", itemName: "Shawarma + 1 Sausage", expectedPriceKobo: 200_000 };
const HALLS = ["Paul Hall", "Juanita Hall", "Charles Hall", "Peter Hall", "Deborah Hall", "Faith Hall", "Lydia Hall", "Mary Hall", "Daniel Hall", "Joseph Hall"];
const transferText = (naira: string) => `Send ₦${naira} to:\nAccount number: 9479959026\nBank: Flutterwave MFB\nName: Prime That\n\nOrder ID: PR-55120`;

// ---------------------------------------------------------------- text helpers

test("rooms and halls are compared the way a student types them", () => {
  assert.equal(normaliseRoom(" d 208 "), "D208");
  assert.equal(normaliseRoom("d-208"), "D208");
  assert.equal(hallKey("JOSEPH  Hall"), hallKey("joseph"));
  assert.ok(sameAddress({ hall: "Joseph Hall", room: "D208" }, { hall: "joseph", room: "d 208" }));
  assert.ok(!sameAddress({ hall: "Joseph Hall", room: "D208" }, { hall: "Joseph Hall", room: "D209" }));
  assert.ok(!sameAddress({ hall: "Joseph Hall", room: "D208" }, { hall: "Mary Hall", room: "D208" }));
});

test("Prime's 'Deliver to' text is read back into hall and room", () => {
  assert.deepEqual(parseDeliverTo("Joseph Hall, Room D208"), { hall: "Joseph Hall", room: "D208" });
  assert.deepEqual(parseDeliverTo("Paul Hall, Room a 12"), { hall: "Paul Hall", room: "A12" });
  assert.equal(parseDeliverTo("Joseph Hall"), null);
  assert.equal(parseDeliverTo("somewhere"), null);
});

test("an address is checked against Prime's halls; nothing is guessed", () => {
  const ok = checkAddress({ hall: "joseph", room: "d 208" }, HALLS);
  assert.deepEqual(ok, { ok: true, address: { hall: "Joseph Hall", room: "D208" } });
  assert.ok(!checkAddress({ hall: "Hogwarts", room: "D208" }, HALLS).ok, "unknown hall is refused");
  assert.ok(!checkAddress({ hall: "Joseph Hall", room: "" }, HALLS).ok, "room is required");
  assert.ok(!checkAddress({ hall: "Joseph Hall", room: "DOOR" }, HALLS).ok, "a room has a number");
  assert.ok(!checkAddress({ hall: "", room: "D208" }, HALLS).ok, "hall is required");
  assert.equal(formatAddress({ hall: "Joseph Hall", room: "D208" }), "Joseph Hall, Room D208");
  assert.equal(confirmAddressText({ hall: "Joseph Hall", room: "D208" }), "📍 Deliver to Joseph Hall, Room D208?");
});

// ---------------------------------------------------------------- the flow

/** Prime after checkout: a profile address, Change hall / Change room, then the transfer once confirmed. */
class DeliveryPrime extends FakePrime {
  typed: string[] = [];
  private mode: "deliver" | "halls" | "room" | "other" = "other";
  constructor(public hall: string, public room: string, private opts2: { hallsMissing?: boolean; ignoreRoom?: boolean; noSendText?: boolean } = {}) {
    super({ cartButtons: ["Checkout →"], checkoutReply: { text: "unused", buttons: [] } });
    if (opts2.noSendText) (this as any).sendText = undefined;
  }
  private deliver(): BotScreen {
    this.mode = "deliver";
    return {
      text: `📍 Deliver to ${this.hall}, Room ${this.room}?`,
      buttons: [{ row: 0, col: 0, label: "✅ Deliver here" }, { row: 1, col: 0, label: "🏠 Change hall" }, { row: 1, col: 1, label: "🔢 Change room" }],
    };
  }
  async sendText(text: string): Promise<BotScreen> {
    this.typed.push(text);
    if (this.mode !== "room") throw new Error("Prime did not ask for a room");
    if (!this.opts2.ignoreRoom) this.room = text;
    return this.deliver();
  }
  async click(screen: BotScreen, button: BotButton): Promise<BotScreen> {
    const label = button.label;
    if (label === "Checkout →") {
      await super.click(screen, button);
      return this.deliver();
    }
    if (label === "✅ Deliver here") return { text: transferText("2,600"), buttons: [] };
    if (label === "🏠 Change hall") {
      this.clicks.push(label);
      this.mode = "halls";
      const shown = this.opts2.hallsMissing ? HALLS.filter((h) => h !== "Mary Hall") : HALLS;
      return { text: "Pick your hall", buttons: shown.map((h, i) => ({ row: i, col: 0, label: h })) };
    }
    if (label === "🔢 Change room") {
      this.clicks.push(label);
      this.mode = "room";
      return { text: "Type your room number", buttons: [] };
    }
    if (this.mode === "halls" && HALLS.includes(label)) {
      this.clicks.push(label);
      this.hall = label;
      return this.deliver();
    }
    return super.click(screen, button);
  }
}

const order = (bot: DeliveryPrime, delivery?: { hall: string; room: string }) =>
  runCartOrder(bot, [shawarma], { payWith: "transfer", ...(delivery ? { delivery } : {}) });

test("the student's address is already on Prime: delivery is just confirmed", async () => {
  const bot = new DeliveryPrime("Joseph Hall", "D208");
  const r = await order(bot, { hall: "Joseph Hall", room: "D208" });
  assert.ok(r.ok && r.payment.status === "awaiting_transfer", JSON.stringify(r));
  assert.ok(!bot.clicks.some((c) => /change/i.test(c)));
  assert.deepEqual(bot.typed, []);
});

test("a different hall and room: Prime is changed to the student's, then delivery is confirmed", async () => {
  const bot = new DeliveryPrime("Joseph Hall", "D208");
  const r = await order(bot, { hall: "Mary Hall", room: "b 14" });
  assert.ok(r.ok && r.payment.status === "awaiting_transfer", JSON.stringify(r));
  assert.equal(`${bot.hall}, ${bot.room}`, "Mary Hall, B14");
  assert.deepEqual(bot.typed, ["B14"]);
  assert.ok(r.ok && r.steps.includes("Prime now delivers to Mary Hall, Room B14"));
  assert.ok(bot.clicks.indexOf("Mary Hall") < bot.clicks.indexOf("🔢 Change room"), "hall first, then room");
});

test("only the room differs: the hall is left alone", async () => {
  const bot = new DeliveryPrime("Joseph Hall", "D208");
  const r = await order(bot, { hall: "Joseph Hall", room: "D310" });
  assert.ok(r.ok, JSON.stringify(r));
  assert.ok(!bot.clicks.includes("🏠 Change hall"));
  assert.deepEqual(bot.typed, ["D310"]);
});

test("Prime's hall list has no such hall: the order stops before payment", async () => {
  const bot = new DeliveryPrime("Joseph Hall", "D208", { hallsMissing: true });
  const r = await order(bot, { hall: "Mary Hall", room: "B14" });
  assert.ok(!r.ok && r.code === "DELIVERY_MISMATCH", JSON.stringify(r));
  assert.ok(!bot.clicks.includes("✅ Deliver here"), "delivery is never confirmed to the wrong place");
  assert.equal(!r.ok && r.payment, undefined, "no payment started");
});

test("Prime ignores the new room: the order stops, it never confirms the old address", async () => {
  const bot = new DeliveryPrime("Joseph Hall", "D208", { ignoreRoom: true });
  const r = await order(bot, { hall: "Joseph Hall", room: "D310" });
  assert.ok(!r.ok && r.code === "DELIVERY_MISMATCH", JSON.stringify(r));
  assert.ok(!bot.clicks.includes("✅ Deliver here"));
});

test("a connection that cannot type a room number stops instead of guessing", async () => {
  const bot = new DeliveryPrime("Joseph Hall", "D208", { noSendText: true });
  const r = await order(bot, { hall: "Joseph Hall", room: "D310" });
  assert.ok(!r.ok && r.code === "DELIVERY_MISMATCH", JSON.stringify(r));
  assert.ok(!bot.clicks.includes("🔢 Change room"), "no button is pressed that cannot be finished");
});

test("no address given: Prime's saved one is confirmed, and the steps say so", async () => {
  const bot = new DeliveryPrime("Joseph Hall", "D208");
  const r = await order(bot);
  assert.ok(r.ok, JSON.stringify(r));
  assert.ok(r.ok && r.steps.some((s) => /no delivery address given/.test(s)));
});
