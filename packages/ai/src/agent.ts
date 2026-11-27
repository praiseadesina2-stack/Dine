/**
 * Dine ordering agent (contracts/ordering.md): places an order on Prime's Telegram
 * bot for a student, through a Dine-owned Telegram session. Code, not a model.
 *
 * The backend calls placeOrder() only after the policy check allowed the order and
 * the student's wallet amount is reserved. The flow itself lives in
 * order/prime-flow.ts (exact button matching, price check, fail closed); this file
 * is the Telegram driver plus a lock so one session runs one order at a time.
 */
import dotenv from "dotenv";
import path from "path";
import { fileURLToPath } from "url";
import { TelegramClient } from "telegram";
import { StringSession } from "telegram/sessions/index.js";
import {
  runCartOrder,
  type BotButton, type BotScreen, type CartLine, type OrderFailure, type OrderFlowResult, type OrderStage, type OrderTarget as FlowTarget, type PayWith, type PrimeBot, type VerifiedLine,
} from "./order/prime-flow.js";
import { judgeTopUp, readPrimeWallet, type FundingAccount, type PaymentEvidence, type PrimeWallet, type TopUpCheck } from "./order/prime-wallet.js";
import type { BankTransfer } from "./order/prime-transfer.js";
import { runOrderAndPay } from "./order/order-and-pay.js";
import type { DeliveryAddress } from "./order/delivery.js";
import { PAID_MESSAGE, type KoraPayouts, type TransferPayment } from "./order/pay-transfer.js";
import { KoraPaymentService } from "./kora.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config();
dotenv.config({ path: path.resolve(__dirname, "../../../.env") });

export interface OrderTarget extends FlowTarget {
  botUsername?: string; // defaults to process.env.PRIME_BOT_USERNAME || "orderfromprimebot"
  /** Ignored: Prime delivers to the Dine account's profile (ordering.md guarantee 9). Kept so older callers compile. */
  hall?: string;
  /** Ignored, as `hall`. */
  room?: string;
}

/** Older shape of Prime's transfer details (amount in naira). No longer returned; see AgentOrderResult.bankPaymentDetails. */
export interface BankPaymentDetails {
  accountNumber: string;
  bankName: string;
  accountName: string;
  amount: number;
}

/** PRIME_PAY_MODE: "wallet" (Prime wallet float) or "transfer" (bank transfer per order, the default). */
function payModeFromEnv(): PayWith {
  return process.env.PRIME_PAY_MODE === "wallet" ? "wallet" : "transfer";
}

export interface AgentOrderResult {
  /** True only when Prime gave a payment link or confirmed the order. */
  success: boolean;
  message: string;
  /** Set when success is false. */
  code?: OrderFailure;
  /** How far the order got. */
  stage: OrderStage;
  /** True once "Add to cart" was pressed: the Prime cart may hold items and must be cleared before a retry. */
  cartTouched: boolean;
  /** Prime's total for the food in the tray, in kobo (items × qty plus packs). */
  totalKobo?: number;
  /** Prime's per-order fee (₦600 by default). */
  primeFeeKobo?: number;
  /** totalKobo + primeFeeKobo: what Dine paid (or must pay) Prime. */
  amountDueKobo?: number;
  /** Success only: every line as Prime showed it when added. */
  lines?: VerifiedLine[];
  /** Failure only: the tray line the order stopped on, when it stopped on one. */
  item?: { vendorName: string; itemName: string };
  paystackUrl?: string;
  orderRef?: string;
  /**
   * Proof of payment from the Prime wallet balance (set once checkout was pressed).
   * Capture the student's reservation only on status "verified"; on "uncertain",
   * reconcile before any retry; on "not_paid", release it.
   */
  payment?: PaymentEvidence;
  /** The virtual account Prime gave for this checkout, and the amount it asked (= totalKobo). The agent pays it itself. */
  transfer?: BankTransfer;
  /** Transfer mode: the Kora reference used for this order's payout. Store it with the student's hold. */
  reference?: string;
  /** Transfer mode: what happened to the payout (checks, Kora status, a line for the student in `payout.message`). */
  payout?: TransferPayment;
  /**
   * NEVER SET any more: the agent pays Prime itself. Kept only so older callers compile;
   * a caller that paid whenever this was present would otherwise pay Prime twice.
   */
  bankPaymentDetails?: BankPaymentDetails;
  /** VENDOR_NOT_FOUND / ITEM_NOT_FOUND: similar names on Prime, for "Did you mean…?". Never ordered automatically. */
  suggestions?: string[];
  /** PRIME_WALLET_LOW only: top the Prime wallet up by at least shortfallKobo, then retry. */
  topUp?: { shortfallKobo: number; balanceKobo: number; fundingAccount?: FundingAccount };
  stepsCompleted: string[];
}

/** How long to wait for Prime to answer one message or button press. */
const REPLY_TIMEOUT_MS = 12_000;
/** Telegram rate-limits reading history ("flood wait" seen at 400 ms); poll more gently. */
const POLL_MS = 900;

/** One order at a time per Telegram session: concurrent orders would read each other's bot replies. */
const sessionLocks = new Map<string, Promise<unknown>>();

export class DineOrderingAgent {
  private client: TelegramClient | null = null;
  private apiId: number;
  private apiHash: string;
  private sessionString: string;
  private kora: KoraPayouts;

  /** `kora` defaults to KoraPaymentService (KORA_SECRET_KEY); tests pass a fake. */
  constructor(opts: { kora?: KoraPayouts } = {}) {
    this.kora = opts.kora ?? new KoraPaymentService();
    this.apiId = parseInt(process.env.TELEGRAM_API_ID || "0", 10);
    this.apiHash = process.env.TELEGRAM_API_HASH || "";
    this.sessionString = process.env.TELEGRAM_STRING_SESSION || "";
  }

  public isConfigured(): boolean {
    return Boolean(this.apiId && this.apiHash && this.sessionString);
  }

  public async getClient(): Promise<TelegramClient> {
    if (this.client && this.client.connected) {
      return this.client;
    }

    if (!this.isConfigured()) {
      throw new Error(
        "DineOrderingAgent is missing credentials. Please set TELEGRAM_API_ID, TELEGRAM_API_HASH, and TELEGRAM_STRING_SESSION in .env"
      );
    }

    const session = new StringSession(this.sessionString);
    this.client = new TelegramClient(session, this.apiId, this.apiHash, {
      connectionRetries: 5,
    });

    await this.client.connect();
    return this.client;
  }

  /** Places one item on Prime. Same as placeTrayOrder with a one-line tray. */
  public async placeOrder(target: OrderTarget): Promise<AgentOrderResult> {
    const { botUsername, hall: _hall, room: _room, ...line } = target;
    return this.placeTrayOrder([line], botUsername);
  }

  /**
   * Orders a whole tray from Prime AND pays for it: every line (any vendors) in ONE Prime
   * cart, ONE checkout, ONE payment. Every item is checked before anything goes in the
   * cart. Queues behind any order already running on this session (the payment
   * confirmation is read from the same chat). Build `lines` with trayToCartLines().
   *
   * Payment follows PRIME_PAY_MODE unless `payWith` is given:
   *  - "transfer" (default): pays the virtual account Prime shows for this checkout via
   *    Kora, then waits for Prime's "payment received". `reference` should be the
   *    student's hold reference (one is made if omitted; it comes back on the result).
   *  - "wallet": pays from the Prime wallet float.
   * Then act on result.payment.status: verified or simulated (test keys) → capture;
   * not_paid → release; uncertain → hold and reconcile.
   */
  public async placeTrayOrder(
    lines: CartLine[],
    botUsername?: string,
    opts: { payWith?: PayWith; reference?: string; confirmTimeoutMs?: number; maxPayPrimeKobo?: number; delivery?: DeliveryAddress } = {},
  ): Promise<AgentOrderResult> {
    const payWith = opts.payWith ?? payModeFromEnv();
    const reference = opts.reference?.trim() || `dine_order_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    return this.withSession(() => this.placeTrayOrderNow(lines, botUsername, payWith, reference, opts.confirmTimeoutMs, opts.maxPayPrimeKobo, opts.delivery));
  }

  /**
   * Reads the Dine account's Prime wallet: balance and the bank account that funds it.
   * The backend uses it for the float check and before a top-up.
   */
  public async readPrimeWallet(botUsername?: string): Promise<PrimeWallet> {
    return this.withSession(async () => readPrimeWallet(await this.primeBot(botUsername)));
  }

  /**
   * After a Kora payout to the Prime funding account: has it reached the Prime wallet?
   * Polls until the balance rose by at least amountKobo over previousBalanceKobo, or the
   * time runs out. "not_yet" never means pay again: reconcile the payout with Kora first.
   */
  public async checkTopUp(args: { previousBalanceKobo: number; amountKobo: number; timeoutMs?: number; pollMs?: number; botUsername?: string }): Promise<TopUpCheck> {
    const pollMs = args.pollMs ?? 10_000;
    const deadline = Date.now() + (args.timeoutMs ?? 60_000);
    while (true) {
      const check = judgeTopUp(args.previousBalanceKobo, await this.readPrimeWallet(args.botUsername), args.amountKobo);
      if (check.status === "landed" || Date.now() + pollMs > deadline) return check;
      await new Promise((r) => setTimeout(r, pollMs));
    }
  }

  /** One Prime conversation at a time per Telegram session. */
  private async withSession<T>(work: () => Promise<T>): Promise<T> {
    const key = this.sessionString || "default";
    const previous = sessionLocks.get(key) ?? Promise.resolve();
    const run = previous.catch(() => undefined).then(work);
    sessionLocks.set(key, run);
    try {
      return await run;
    } finally {
      if (sessionLocks.get(key) === run) sessionLocks.delete(key);
    }
  }

  private async primeBot(botUsername?: string): Promise<PrimeBot> {
    const client = await this.getClient();
    const username = (botUsername || process.env.PRIME_BOT_USERNAME || "orderfromprimebot").replace(/^@/, "");
    return new TelegramPrimeBot(client, await client.getEntity(username));
  }

  private async placeTrayOrderNow(lines: CartLine[], botUsername: string | undefined, payWith: PayWith, reference: string, confirmTimeoutMs?: number, maxPayPrimeKobo?: number, delivery?: DeliveryAddress): Promise<AgentOrderResult> {
    let bot: PrimeBot;
    try {
      bot = await this.primeBot(botUsername);
    } catch (err: any) {
      return { success: false, code: "BOT_ERROR", stage: "start", cartTouched: false, message: `Could not reach Prime: ${err?.message ?? err}`, stepsCompleted: [] };
    }
    if (payWith === "wallet") return toAgentResult(await runCartOrder(bot, lines, { payWith, ...(delivery ? { delivery } : {}) }));
    // Allowed payee: PRIME_PAYEE_NAMES, else "Prime <name>" read from Prime's greeting on this order.
    const { order, payout } = await runOrderAndPay(bot, lines, { kora: this.kora, reference, confirmTimeoutMs, maxPayPrimeKobo, ...(delivery ? { delivery } : {}) });
    return { ...toAgentResult(order), reference, ...(payout ? { payout } : {}) };
  }
}

/** The flow's result in the shape the backend reads. */
export function toAgentResult(r: OrderFlowResult): AgentOrderResult {
  if (r.ok) {
    return {
      success: true,
      stage: "done",
      cartTouched: true,
      message:
        r.payment.status === "verified" ? (r.payment.method === "bank_transfer" ? PAID_MESSAGE : "Order placed on Prime and paid from the Prime wallet.")
        // Test keys: reads like a real payment for testers; payment.status "simulated" tells the backend Prime was not paid.
        : r.payment.status === "simulated" ? PAID_MESSAGE
        : r.payment.status === "awaiting_transfer" ? "Order placed on Prime; waiting for the bank transfer."
        : r.payment.status === "not_paid" && r.payment.method === "bank_transfer" ? `Order placed on Prime but not paid: ${r.payment.detail}`
        : r.payment.status === "uncertain" ? "Order placed on Prime; payment is uncertain, reconcile before any retry."
        : r.paystackUrl ? "Order placed on Prime; not paid yet, Prime returned a checkout link."
        : "Order placed on Prime; not paid yet.",
      totalKobo: r.totalKobo,
      primeFeeKobo: r.primeFeeKobo,
      amountDueKobo: r.amountDueKobo,
      lines: r.lines,
      paystackUrl: r.paystackUrl,
      orderRef: r.orderRef,
      payment: r.payment,
      ...(r.transfer ? { transfer: r.transfer } : {}),
      stepsCompleted: r.steps,
    };
  }
  return {
    success: false,
    code: r.code,
    stage: r.stage,
    cartTouched: r.cartTouched,
    message: r.detail,
    totalKobo: r.totalKobo,
    ...(r.item ? { item: r.item } : {}),
    ...(r.payment ? { payment: r.payment } : {}),
    ...(r.suggestions ? { suggestions: r.suggestions } : {}),
    ...(r.topUp ? { topUp: r.topUp } : {}),
    stepsCompleted: r.steps,
  };
}

/**
 * PrimeBot over GramJS. Prime may answer with several messages at once (on /start: "Hi
 * <name>! 👋" carrying the bottom keyboard with 🛒 My Cart and 💰 Wallet, then a greeting
 * with inline buttons), and may edit a message in place instead of sending a new one. So
 * a reply is EVERY incoming message that is new or changed since the action, merged into
 * one screen: texts joined, buttons from all of them (rows numbered on, message by message).
 */
class TelegramPrimeBot implements PrimeBot {
  /** Which Telegram message (and position in it) each screen button came from. */
  private origin = new WeakMap<BotButton, { message: any; i: number; j: number; reply: boolean; text: string }>();

  constructor(private client: TelegramClient, private bot: any) {}

  async start(): Promise<BotScreen> {
    const before = await this.snapshot();
    await this.client.sendMessage(this.bot, { message: "/start" });
    return this.waitForReply(before);
  }

  async sendText(text: string): Promise<BotScreen> {
    const before = await this.snapshot();
    await this.client.sendMessage(this.bot, { message: text });
    return this.waitForReply(before);
  }

  async click(_screen: BotScreen, button: BotButton): Promise<BotScreen> {
    const from = this.origin.get(button);
    if (!from) throw new Error(`button "${button.label}" is not from a Prime message`);
    const before = await this.snapshot();
    // Bottom-keyboard buttons just send their text; inline buttons are pressed on their message.
    if (from.reply) await this.client.sendMessage(this.bot, { message: from.text });
    else await from.message.click({ i: from.i, j: from.j });
    return this.waitForReply(before);
  }

  private stamp(m: any): string {
    return `${m.editDate ?? 0}:${m.message ?? ""}`;
  }

  /** Recent messages (id → edit stamp), to tell new or edited messages from old ones. */
  private async snapshot(): Promise<Map<number, string>> {
    const recent = await this.client.getMessages(this.bot, { limit: 10 });
    return new Map(recent.map((m: any) => [m.id, this.stamp(m)]));
  }

  /** Incoming messages new or changed since `before`, oldest first. */
  private async changedSince(before: Map<number, string>): Promise<any[]> {
    const maxId = Math.max(0, ...before.keys());
    const recent = await this.client.getMessages(this.bot, { limit: 10 });
    return [...recent]
      .filter((m: any) => !m.out && (m.id > maxId || (before.has(m.id) && before.get(m.id) !== this.stamp(m))))
      .sort((a: any, b: any) => a.id - b.id);
  }

  /** Messages (id → edit stamp) present at the last markChat(); anything else is new. */
  private marked = new Map<number, string>();

  async markChat(): Promise<void> {
    const recent = await this.client.getMessages(this.bot, { limit: 10 });
    this.marked = new Map(recent.map((m: any) => [m.id, `${m.editDate ?? 0}:${m.message ?? ""}`]));
  }

  async waitForMessage(pattern: RegExp, timeoutMs: number): Promise<BotScreen | null> {
    const deadline = Date.now() + timeoutMs;
    const minId = Math.min(...this.marked.keys(), Number.MAX_SAFE_INTEGER);
    while (Date.now() < deadline) {
      const recent = await this.client.getMessages(this.bot, { limit: 10 });
      // Oldest first, so the first confirmation after the mark wins. New messages, or ones
      // Prime edited since the mark (it may edit the checkout message in place).
      for (const m of [...recent].reverse()) {
        if (m.out || (m.id < minId && !this.marked.has(m.id))) continue;
        const stamp = `${m.editDate ?? 0}:${m.message ?? ""}`;
        if (this.marked.get(m.id) === stamp) continue;
        if (pattern.test(String(m.message ?? ""))) return this.toScreen(m);
      }
      await new Promise((r) => setTimeout(r, 3_000));
    }
    return null;
  }

  private async waitForReply(before: Map<number, string>): Promise<BotScreen> {
    const deadline = Date.now() + REPLY_TIMEOUT_MS;
    while (Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, POLL_MS));
      let changed = await this.changedSince(before);
      if (!changed.length) continue;
      // Prime may still be sending its second message or finishing an edit: wait until
      // nothing more changes, then take everything that did.
      for (let i = 0; i < 4; i++) {
        await new Promise((r) => setTimeout(r, POLL_MS * 2));
        const again = await this.changedSince(before);
        const same = again.length === changed.length && again.every((m: any, k: number) => m.id === changed[k].id && this.stamp(m) === this.stamp(changed[k]));
        changed = again;
        if (same) break;
      }
      return this.toScreen(changed);
    }
    throw new Error("Prime did not reply in time");
  }

  private toScreen(input: any | any[]): BotScreen {
    const msgs: any[] = Array.isArray(input) ? input : [input];
    const buttons: BotButton[] = [];
    let rowBase = 0;
    for (const m of msgs) {
      const rows: any[] = m.replyMarkup?.rows ?? [];
      const reply = m.replyMarkup?.className === "ReplyKeyboardMarkup";
      rows.forEach((row: any, r: number) =>
        (row.buttons ?? []).forEach((btn: any, c: number) => {
          const b: BotButton = { row: rowBase + r, col: c, label: String(btn.text ?? ""), ...(btn.url ? { url: btn.url } : {}) };
          this.origin.set(b, { message: m, i: r, j: c, reply, text: String(btn.text ?? "") });
          buttons.push(b);
        }),
      );
      rowBase += rows.length;
    }
    return { text: msgs.map((m) => String(m.message ?? "")).join("\n\n"), buttons };
  }
}
