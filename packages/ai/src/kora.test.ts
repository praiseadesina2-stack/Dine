/**
 * KoraPaymentService's HTTP layer with fetch stubbed: what is actually sent to Kora in live
 * mode versus test mode, and how Kora's replies map to results. The guard logic around it
 * (payPrimeTransfer) is tested with a fake Kora in order/payments.test.ts; this covers the
 * real requests that fake skips. No network, no environment: keys are passed in.
 */
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { KoraPaymentService } from "./kora.js";
import { payPrimeTransfer } from "./order/pay-transfer.js";

type Call = { url: string; method: string; auth: string; body: any };
const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });

/** Replies in order, recording every request. */
function stubFetch(...replies: { status?: number; body: any }[]): Call[] {
  const calls: Call[] = [];
  globalThis.fetch = (async (url: any, init: any = {}) => {
    calls.push({ url: String(url), method: init.method ?? "GET", auth: init.headers?.Authorization ?? "", body: init.body ? JSON.parse(init.body) : undefined });
    const r = replies.shift();
    if (!r) throw new Error("unexpected extra request");
    return new Response(JSON.stringify(r.body), { status: r.status ?? 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  return calls;
}

const payout = { bankCode: "110002", accountNumber: "9479959026", amount: 2600, reference: "dine_order_1", customerName: "Prime That" };

test("live key: the payout goes to Prime's real bank and account, for the exact amount and reference", async () => {
  const calls = stubFetch({ body: { status: true, message: "Transfer initiated", data: { status: "processing" } } });
  const r = await new KoraPaymentService("sk_live_x", "pk_live_x").disburse(payout);
  assert.ok(r.success);
  assert.equal(r.status, "processing");
  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /\/transactions\/disburse$/);
  assert.equal(calls[0].method, "POST");
  assert.equal(calls[0].auth, "Bearer sk_live_x", "payouts use the secret key");
  assert.equal(calls[0].body.reference, "dine_order_1");
  assert.equal(calls[0].body.destination.amount, 2600);
  assert.equal(calls[0].body.destination.currency, "NGN");
  assert.deepEqual(calls[0].body.destination.bank_account, { bank: "110002", account: "9479959026" });
});

test("test key: the payout is redirected to Kora's sandbox account, never Prime's", async () => {
  const calls = stubFetch({ body: { status: true, data: { status: "success" } } });
  await new KoraPaymentService("sk_test_x", "pk_test_x").disburse(payout);
  assert.deepEqual(calls[0].body.destination.bank_account, { bank: "033", account: "0000000000" });
});

test("a payout without a secret key sends nothing", async () => {
  const saved = process.env.KORA_SECRET_KEY;
  delete process.env.KORA_SECRET_KEY; // the service falls back to the environment; this test is about "no key at all"
  try {
    const calls = stubFetch();
    const r = await new KoraPaymentService("", "").disburse(payout);
    assert.ok(!r.success && r.status === "not_configured");
    assert.equal(calls.length, 0);
  } finally {
    if (saved !== undefined) process.env.KORA_SECRET_KEY = saved;
  }
});

test("a dropped connection is a network_error, which payPrimeTransfer holds as uncertain (never resent)", async () => {
  globalThis.fetch = (async () => { throw new Error("socket hang up"); }) as typeof fetch;
  const kora = new KoraPaymentService("sk_live_x", "pk_live_x");
  const r = await kora.disburse(payout);
  assert.ok(!r.success && r.status === "network_error");
  const live = await payPrimeTransfer({
    kora: { isConfigured: () => true, isTestMode: () => false, findBankCode: async () => "110002", resolveAccount: async () => ({ success: true, accountName: "Prime That" }), disburse: (p) => kora.disburse(p) },
    transfer: { accountNumber: "9479959026", bankName: "Flutterwave MFB", accountName: "Prime That", amountKobo: 260_000 },
    totalKobo: 260_000, reference: "dine_order_2", allowedPayees: ["Prime That"],
  });
  assert.equal(live.status, "uncertain");
});

test("Kora rejecting a payout over HTTP (e.g. low Kora balance) is held as uncertain today: reconcile, not retried", async () => {
  stubFetch({ status: 400, body: { status: false, message: "Insufficient balance" } });
  const kora = new KoraPaymentService("sk_live_x", "pk_live_x");
  const live = await payPrimeTransfer({
    kora: { isConfigured: () => true, isTestMode: () => false, findBankCode: async () => "110002", resolveAccount: async () => ({ success: true, accountName: "Prime That" }), disburse: (p) => kora.disburse(p) },
    transfer: { accountNumber: "9479959026", bankName: "Flutterwave MFB", accountName: "Prime That", amountKobo: 260_000 },
    totalKobo: 260_000, reference: "dine_order_3", allowedPayees: ["Prime That"],
  });
  assert.equal(live.status, "uncertain");
  assert.match(live.detail, /Insufficient balance/);
});

test("verifyPayout: success only when Kora says success; processing is not paid yet", async () => {
  const kora = new KoraPaymentService("sk_live_x", "pk_live_x");
  const calls = stubFetch(
    { body: { status: true, data: { status: "success", reference: "dine_order_1" } } },
    { body: { status: true, data: { status: "processing", reference: "dine_order_1" } } },
    { status: 404, body: { status: false, message: "Transaction not found" } },
  );
  assert.ok((await kora.verifyPayout("dine_order_1")).success);
  const pending = await kora.verifyPayout("dine_order_1");
  assert.ok(!pending.success && pending.status === "processing");
  assert.ok(!(await kora.verifyPayout("nope")).success);
  assert.match(calls[0].url, /\/transactions\/dine_order_1$/);
});

test("findBankCode: one clear match or nothing; an ambiguous or missing bank is never guessed", async () => {
  const banks = { status: true, data: [{ name: "Flutterwave MFB Limited", code: "110002" }, { name: "Wema Bank", code: "035" }, { name: "Access Bank", code: "044" }, { name: "Access Bank (Diamond)", code: "063" }] };
  const kora = new KoraPaymentService("sk_live_x", "pk_live_x");
  stubFetch({ body: banks });
  assert.equal(await kora.findBankCode("Flutterwave MFB"), "110002");
  stubFetch({ body: banks });
  assert.equal(await kora.findBankCode("Access Bank"), "044", "exact name wins over a partial");
  stubFetch({ body: banks });
  assert.equal(await kora.findBankCode("Unknown Bank"), null);
  stubFetch({ status: 500, body: {} });
  assert.equal(await kora.findBankCode("Wema Bank"), null, "a failed bank list is a stop, not a fallback code");
});

test("resolveAccount returns the bank's name for the account, and a failure says why", async () => {
  const kora = new KoraPaymentService("sk_live_x", "pk_live_x");
  const calls = stubFetch(
    { body: { status: true, data: { account_name: "PRIME THAT", account_number: "9479959026", bank_code: "110002" } } },
    { status: 422, body: { status: false, message: "Account not found" } },
  );
  const ok = await kora.resolveAccount("9479959026", "110002");
  assert.deepEqual([ok.success, ok.accountName], [true, "PRIME THAT"]);
  assert.deepEqual(calls[0].body, { bank: "110002", account: "9479959026" });
  const bad = await kora.resolveAccount("0000000001", "110002");
  assert.ok(!bad.success);
  assert.match(bad.message ?? "", /not found/i);
});
