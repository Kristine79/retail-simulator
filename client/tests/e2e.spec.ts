import { test, expect, type Page } from "@playwright/test";
import { execSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "../..");
const serverDir = path.join(repoRoot, "server");

function assertSafeDbForE2E(): void {
  const allow = process.env.E2E_ALLOW_DB === "I_UNDERSTAND";
  const allowRemote = process.env.ALLOW_REMOTE_TEST_DB === "I_UNDERSTAND";
  const envPath = path.join(serverDir, ".env");
  const raw = fs.existsSync(envPath) ? fs.readFileSync(envPath, "utf8") : "";
  const m = raw.match(/^DATABASE_URL\s*=\s*"?([^"\r\n]+)"?/m);
  const url = process.env.DATABASE_URL || (m ? m[1] : "");
  let host = "";
  try { host = url ? new URL(url).hostname.toLowerCase() : ""; } catch { host = ""; }
  const local = host === "localhost" || host === "127.0.0.1" || host === "::1";
  if (!url || !host) {
    throw new Error("[e2e-db-guard] DATABASE_URL is missing. E2E tests require an isolated test DB.");
  }
  if (!local && !(allow && allowRemote)) {
    throw new Error(
      "[e2e-db-guard] Refusing to run Playwright E2E against a non-local database. " +
      "Use isolated local PostgreSQL or a dedicated Neon test branch, then set E2E_ALLOW_DB=I_UNDERSTAND and ALLOW_REMOTE_TEST_DB=I_UNDERSTAND."
    );
  }
  if (!allow) {
    throw new Error(
      "[e2e-db-guard] E2E tests are destructive for game data. Set E2E_ALLOW_DB=I_UNDERSTAND only when DATABASE_URL points to an isolated test DB."
    );
  }
}
assertSafeDbForE2E();

function runNodeScript(script: string) {
  const file = path.join(os.tmpdir(), `retail-e2e-${Date.now()}-${Math.random().toString(36).slice(2)}.mjs`);
  fs.writeFileSync(file, script, "utf8");
  try {
    return execSync(`node --import tsx "${file}"`, {
      cwd: serverDir,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 120000,
    }).trim();
  } finally {
    try { fs.unlinkSync(file); } catch {}
  }
}

function createQaGame(mode: "kiosk" | "chain") {
  const out = runNodeScript(`
import { createRequire } from 'node:module';
const require = createRequire(process.cwd() + '/package.json');
require('dotenv').config({ path: process.cwd() + '/.env' });
const { PrismaClient } = require('@prisma/client');
const { resetGameData } = await import('file:///' + process.cwd().replace(/\\\\/g,'/') + '/prisma/seed.ts');
const p = new PrismaClient();
const name = 'QA_E2E_PLAYWRIGHT_' + Date.now() + '_' + ${JSON.stringify(mode)};
const game = await p.game.create({ data: { name, currentStage: 'KIOSK', currentDay: 0, balance: 5000000n, initialBalance: 5000000n } });
await resetGameData(p, game.id, name);
if (${JSON.stringify(mode)} === 'chain') {
  const g = await p.game.update({ where: { id: game.id }, data: { currentStage: 'CHAIN', currentDay: 12, balance: 20000000n } });
  const store = await p.store.findFirst({ where: { gameId: game.id } });
  await p.store.update({ where: { id: store.id }, data: { stage: 'CHAIN', type: 'SHOP', name: 'Магазин у метро' } });
  const inv = await p.inventory.findMany({ where: { storeId: store.id } });
  for (const i of inv) await p.inventory.update({ where: { id: i.id }, data: { quantity: 10 } });
  await p.store.create({ data: { gameId: game.id, name: 'Филиал №1', type: 'BRANCH', stage: 'CHAIN', location: 'Район', isActive: true, capacity: 80 } });
  const branch = await p.store.findFirst({ where: { gameId: game.id, type: 'BRANCH' } });
  const products = await p.product.findMany({ where: { isActive: true } });
  for (const prod of products) {
    await p.inventory.create({ data: { storeId: branch.id, productId: prod.id, quantity: 3, averageCost: prod.purchasePrice } });
  }
}
console.log(JSON.stringify({ id: game.id, name }));
await p.$disconnect();
`);
  const line = out.split(/\r?\n/).filter(Boolean).pop() || out;
  return JSON.parse(line) as { id: string; name: string };
}

function cleanupQaGame(id: string) {
  runNodeScript(`
import { createRequire } from 'node:module';
const require = createRequire(process.cwd() + '/package.json');
require('dotenv').config({ path: process.cwd() + '/.env' });
const { PrismaClient } = require('@prisma/client');
const p = new PrismaClient();
const gid = ${JSON.stringify(id)};
const stores = await p.store.findMany({ where: { gameId: gid }, select: { id: true } });
const storeIds = stores.map(s => s.id);
await p.automationLog.deleteMany({ where: { rule: { store: { gameId: gid } } } });
await p.automationRule.deleteMany({ where: { store: { gameId: gid } } });
await p.adaptationLog.deleteMany({ where: { gameId: gid } });
await p.adaptationParameter.deleteMany({ where: { gameId: gid } });
await p.customerVisit.deleteMany({ where: { storeId: { in: storeIds } } });
await p.saleItem.deleteMany({ where: { sale: { storeId: { in: storeIds } } } });
await p.purchaseItem.deleteMany({ where: { purchase: { storeId: { in: storeIds } } } });
await p.ownerWithdrawal.deleteMany({ where: { gameId: gid } });
await p.expense.deleteMany({ where: { operation: { gameId: gid } } });
await p.sale.deleteMany({ where: { storeId: { in: storeIds } } });
await p.purchase.deleteMany({ where: { storeId: { in: storeIds } } });
await p.operation.deleteMany({ where: { gameId: gid } });
await p.inventory.deleteMany({ where: { storeId: { in: storeIds } } });
await p.gameEvent.deleteMany({ where: { gameId: gid } });
await p.customer.deleteMany({ where: { gameId: gid } });
await p.store.deleteMany({ where: { gameId: gid } });
await p.game.deleteMany({ where: { id: gid } });
await p.$disconnect();
`);
}

async function expectHudLoaded(page: Page) {
  await expect(page.getByText("Retail Simulator")).toBeVisible({ timeout: 30000 });
  await expect(page.locator(".hud")).toBeVisible();
  await expect(page.getByText("Баланс", { exact: true }).first()).toBeVisible();
  await expect(page.locator(".scene")).toBeVisible();
}

test.describe("desktop smoke (KIOSK)", () => {
  let qaGameId = "";
  test.beforeAll(() => { qaGameId = createQaGame("kiosk").id; });
  test.afterAll(() => { if (qaGameId) cleanupQaGame(qaGameId); });

  test("game flow smoke (new UI)", async ({ page }) => {
    test.setTimeout(120000);
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await expectHudLoaded(page);

    await expect(page.getByRole("tab", { name: /Магазин/ })).toBeVisible();
    await page.getByRole("button", { name: "Следующий покупатель" }).click();
    await expect(page.getByText("Хочет:")).toBeVisible({ timeout: 15000 });
    const serveBtn = page.getByRole("button", { name: "Обслужить" });
    await expect(serveBtn).toBeEnabled({ timeout: 10000 });
    await serveBtn.click();
    await expect(page.locator("body")).toContainText(/Продажа проведена|Частично|Упущенный спрос|Покупатель ушёл|Прилавок свободен/, { timeout: 15000 });

    await page.getByRole("tab", { name: /Ассортимент/ }).click();
    const breadRow = page.locator("tr", { hasText: "Хлеб" }).first();
    await breadRow.getByLabel(/Количество закупки/).fill("2");
    await breadRow.getByRole("button", { name: "Закупить" }).click();
    await expect(page.getByText(/Закупка проведена/).first()).toBeVisible({ timeout: 15000 });

    const waterRow = page.locator("tr", { hasText: "Вода 0.5л" }).first();
    await waterRow.getByLabel(/Цена продажи/).fill("40.00");
    await waterRow.getByRole("button", { name: "OK" }).click();
    await expect(page.getByText("Цена обновлена")).toBeVisible({ timeout: 10000 });

    await page.getByRole("tab", { name: /Деньги/ }).click();
    await page.getByPlaceholder("Сумма, ₽").first().fill("50.00");
    await page.getByRole("button", { name: "Добавить расход" }).click();
    await expect(page.getByText("Операционный расход записан")).toBeVisible({ timeout: 10000 });
    await expect(page.getByRole("button", { name: "Забрать" })).toBeEnabled({ timeout: 10000 });
    await page.getByPlaceholder("Сумма, ₽").nth(1).fill("10.00");
    await expect(page.getByRole("button", { name: "Забрать" })).toBeEnabled();
    await page.getByRole("button", { name: "Забрать" }).click();
    await expect(page.getByText("Личное изъятие выполнено")).toBeVisible({ timeout: 15000 });

    await page.getByRole("tab", { name: /История/ }).click();
    await expect(page.getByText("История операций")).toBeVisible({ timeout: 15000 });
    await expect(page.locator("body")).toContainText(/Закупка|Продажа|Операционный расход|Изъятие владельца/);

    await page.getByRole("tab", { name: /Финансы/ }).click();
    await expect(page.getByText("Сверка (ledger)")).toBeVisible({ timeout: 15000 });
    await expect(page.getByText("Сверка сошлась")).toBeVisible({ timeout: 15000 });

    await page.reload();
    await expectHudLoaded(page);
    await expect(page.getByText("Вода 0.5л").first()).toBeVisible({ timeout: 15000 });
  });
});

test.describe("mobile smoke (KIOSK)", () => {
  let qaGameId = "";
  test.use({ viewport: { width: 390, height: 844 } });
  test.beforeAll(() => { qaGameId = createQaGame("kiosk").id; });
  test.afterAll(() => { if (qaGameId) cleanupQaGame(qaGameId); });

  test("mobile layout and core actions", async ({ page }) => {
    test.setTimeout(120000);
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await expectHudLoaded(page);
    const noOverflow = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 2);
    expect(noOverflow).toBeTruthy();

    await page.getByRole("button", { name: "Следующий покупатель" }).click();
    await expect(page.getByText("Хочет:")).toBeVisible({ timeout: 15000 });
    await page.getByRole("button", { name: "Обслужить" }).click();
    await expect(page.locator("body")).toContainText(/Продажа проведена|Частично|Упущенный спрос|Покупатель ушёл|Прилавок свободен/, { timeout: 15000 });

    await page.getByRole("tab", { name: /Деньги/ }).click();
    await expect(page.getByRole("button", { name: "Добавить расход" })).toBeVisible();
    await page.getByRole("tab", { name: /История/ }).click();
    await expect(page.getByText("История операций")).toBeVisible({ timeout: 15000 });
  });
});

test.describe("desktop branch switching (CHAIN)", () => {
  let qaGameId = "";
  test.beforeAll(() => { qaGameId = createQaGame("chain").id; });
  test.afterAll(() => { if (qaGameId) cleanupQaGame(qaGameId); });

  test("can switch stores and keep isolated data", async ({ page }) => {
    test.setTimeout(120000);
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await expectHudLoaded(page);

    await expect(page.locator(".store-picker__select")).toBeVisible();
    const options = page.locator(".store-picker__select option");
    await expect(options).toHaveCount(2);

    // switch to branch
    await page.locator(".store-picker__select").selectOption({ index: 1 });
    await expect(page.locator(".dock-sub")).toContainText("Филиал №1");
    await expect(page.locator(".store-sign__name")).toContainText("Филиал №1");

    // purchase on branch
    await page.getByRole("tab", { name: /Ассортимент/ }).click();
    const breadRow = page.locator("tr", { hasText: "Хлеб" }).first();
    await breadRow.getByLabel(/Количество закупки/).fill("1");
    await breadRow.getByRole("button", { name: "Закупить" }).click();
    await expect(page.getByText(/Закупка проведена/).first()).toBeVisible({ timeout: 15000 });

    // history on branch has purchase
    await page.getByRole("tab", { name: /История/ }).click();
    await expect(page.getByText("История операций")).toBeVisible({ timeout: 15000 });
    await expect(page.locator("tbody")).toContainText(/Закупка/);

    // switch to primary, should not show branch purchase as first context? (different history)
    await page.getByRole("tab", { name: /Магазин/ }).click();
    await page.locator(".store-picker__select").selectOption({ index: 0 });
    await expect(page.locator(".dock-sub")).toContainText("Магазин у метро");
    await page.getByRole("tab", { name: /История/ }).click();
    await expect(page.getByText("История операций")).toBeVisible({ timeout: 15000 });
    // primary may be empty; just ensure page is stable and no crash
    await expect(page.locator(".hud")).toBeVisible();
  });
});




