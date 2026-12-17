import test from "node:test";
import assert from "node:assert/strict";
import {
  clearPendingIdempotencyKey,
  getPendingIdempotencyKey,
  isAmbiguousRequestError,
  runIdempotent,
} from "../src/utils/idempotency.ts";

function httpError(status: number, code: string, message: string) {
  return Object.assign(new Error(message), { status, code });
}

test("first request gets a new key, same payload keeps it, changed payload gets a new one", () => {
  const scope = "unit-payload";
  clearPendingIdempotencyKey(scope);
  const body = { gameId: "g1", storeId: "s1", amount: "100" };

  const first = getPendingIdempotencyKey(scope, body);
  assert.match(first, /^unit-payload:/);
  const repeat = getPendingIdempotencyKey(scope, { ...body });
  const changed = getPendingIdempotencyKey(scope, { ...body, amount: "200" });

  assert.equal(first, repeat);
  assert.notEqual(first, changed);
  assert.match(changed, /^unit-payload:/);
  clearPendingIdempotencyKey(scope);
});

test("different operation types do not share a key", () => {
  const body = { gameId: "g1", storeId: "s1", amount: "100" };
  clearPendingIdempotencyKey("unit-scope-sale");
  clearPendingIdempotencyKey("unit-scope-expense");

  const saleKey = getPendingIdempotencyKey("unit-scope-sale", body);
  const expenseKey = getPendingIdempotencyKey("unit-scope-expense", body);

  assert.match(saleKey, /^unit-scope-sale:/);
  assert.match(expenseKey, /^unit-scope-expense:/);
  assert.notEqual(saleKey, expenseKey);
  clearPendingIdempotencyKey("unit-scope-sale");
  clearPendingIdempotencyKey("unit-scope-expense");
});

test("reuses key when retrying the same request after a network error", async () => {
  const scope = "unit-network-retry";
  clearPendingIdempotencyKey(scope);
  const body = { gameId: "g1", productId: "p1", quantity: 2 };
  const keys: string[] = [];
  let attempt = 0;

  const send = async (key: string) => {
    keys.push(key);
    attempt += 1;
    if (attempt === 1) throw new TypeError("fetch failed");
    return "ok";
  };

  await assert.rejects(() => runIdempotent(scope, body, send), /fetch failed/);
  assert.equal(await runIdempotent(scope, body, send), "ok");
  assert.equal(keys[0], keys[1]);
  clearPendingIdempotencyKey(scope);
});

test("reuses key when retrying the same request after HTTP 5xx", async () => {
  const scope = "unit-5xx-retry";
  clearPendingIdempotencyKey(scope);
  const body = { gameId: "g1", storeId: "s1", amount: "100" };
  const keys: string[] = [];
  let attempt = 0;

  const send = async (key: string) => {
    keys.push(key);
    attempt += 1;
    if (attempt === 1) throw httpError(503, "INTERNAL_ERROR", "service unavailable");
    return "ok";
  };

  await assert.rejects(() => runIdempotent(scope, body, send), /service unavailable/);
  assert.equal(await runIdempotent(scope, body, send), "ok");
  assert.equal(keys[0], keys[1]);
  clearPendingIdempotencyKey(scope);
});

test("reuses key when retrying the same request after 409 TRANSACTION_CONFLICT", async () => {
  const scope = "unit-conflict-retry";
  clearPendingIdempotencyKey(scope);
  const body = { gameId: "g1", storeId: "s1", amount: "100" };
  const keys: string[] = [];
  let attempt = 0;

  const send = async (key: string) => {
    keys.push(key);
    attempt += 1;
    if (attempt === 1) throw httpError(409, "TRANSACTION_CONFLICT", "retry with the same key");
    return "ok";
  };

  await assert.rejects(() => runIdempotent(scope, body, send), /retry with the same key/);
  assert.equal(await runIdempotent(scope, body, send), "ok");
  assert.equal(keys[0], keys[1]);
  clearPendingIdempotencyKey(scope);
});

test("clears key after a successful response", async () => {
  const scope = "unit-success-reset";
  clearPendingIdempotencyKey(scope);
  const body = { gameId: "g1", storeId: "s1", amount: "100" };

  const first = await runIdempotent(scope, body, async (key) => key);
  const second = await runIdempotent(scope, body, async (key) => key);

  assert.notEqual(first, second);
  clearPendingIdempotencyKey(scope);
});

test("clears key after a business 4xx error", async () => {
  const scope = "unit-business-error";
  clearPendingIdempotencyKey(scope);
  const body = { gameId: "g1", amount: "100" };
  const keys: string[] = [];
  const businessError = httpError(400, "INSUFFICIENT_FUNDS", "insufficient funds");
  const send = async (key: string) => {
    keys.push(key);
    throw businessError;
  };

  await assert.rejects(() => runIdempotent(scope, body, send), /insufficient funds/);
  await assert.rejects(() => runIdempotent(scope, body, send), /insufficient funds/);

  assert.notEqual(keys[0], keys[1]);
  clearPendingIdempotencyKey(scope);
});

test("parallel requests for the same operation reuse the same pending key", async () => {
  const scope = "unit-parallel";
  clearPendingIdempotencyKey(scope);
  const body = { gameId: "g1", storeId: "s1", productId: "p1", quantity: 2 };
  const keys: string[] = [];
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });

  const start = () => runIdempotent(scope, body, async (key) => {
    keys.push(key);
    await gate;
    return key;
  });

  const first = start();
  const second = start();

  assert.equal(keys.length, 2);
  assert.equal(keys[0], keys[1]);
  release();
  const results = await Promise.all([first, second]);
  assert.deepEqual(results, [keys[0], keys[0]]);

  const next = await runIdempotent(scope, body, async (key) => key);
  assert.notEqual(next, keys[0]);
  clearPendingIdempotencyKey(scope);
});

test("classifies ambiguous request errors", () => {
  assert.equal(isAmbiguousRequestError(new TypeError("fetch failed")), true);
  assert.equal(isAmbiguousRequestError({ status: 503 }), true);
  assert.equal(isAmbiguousRequestError({ status: 409, code: "TRANSACTION_CONFLICT" }), true);
  assert.equal(isAmbiguousRequestError({ status: 409, code: "IDEMPOTENCY_KEY_CONFLICT" }), false);
  assert.equal(isAmbiguousRequestError({ status: 400, code: "VALIDATION_ERROR" }), false);
});
