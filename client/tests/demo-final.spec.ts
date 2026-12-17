import { test, expect, type Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

const outDir = path.resolve("test-results/final-demo");

async function shot(page: Page, name: string) {
  await page.screenshot({ path: path.join(outDir, name), fullPage: true });
}

test.describe("demo final verification", () => {
  test("desktop full flow + console/network + persistence", async ({ page }) => {
    test.setTimeout(180000);
    const mutating: string[] = [];
    const pageErrors: string[] = [];
    page.on("request", (req) => {
      const m = req.method();
      const url = req.url();
      if (url.includes("/api/") && ["POST", "PUT", "PATCH", "DELETE"].includes(m)) mutating.push(`${m} ${url}`);
    });
    page.on("pageerror", (err) => pageErrors.push(String(err)));

    await page.goto("/", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("button", { name: "Демо-режим" }).first()).toBeVisible({ timeout: 30000 });
    await page.getByRole("button", { name: "Демо-режим" }).first().click();

    await expect(page.getByText("Демо-режим").first()).toBeVisible();
    await expect(page.locator(".store-picker__select")).toContainText("Ларёк у метро");
    for (const name of ["Вода 0.5 л","Хлеб","Молоко 1 л","Шоколад","Чипсы","Кофе баночный"]) {
      await expect(page.getByText(name).first()).toBeVisible();
    }
    await shot(page, "01-kiosk-start.png");

    // Sell
    await page.getByRole("button", { name: "Следующий покупатель" }).click();
    await expect(page.getByText("Хочет:")).toBeVisible({ timeout: 10000 });
    await page.getByRole("button", { name: "Обслужить" }).click();
    await expect(page.locator("body")).toContainText(/Продажа проведена|Частично|Покупатель ушёл|Свободная продажа/);

    // Buy water
    await page.getByRole("tab", { name: /Ассортимент/ }).click();
    const waterRow = page.locator("tr", { hasText: "Вода 0.5 л" }).first();
    await waterRow.getByRole("button", { name: "Закупить" }).click();
    await expect(page.locator("body")).toContainText(/Закупка проведена|Недостаточно средств/);

    // Advance day
    await page.getByRole("tab", { name: /Магазин/ }).click();
    await page.getByRole("button", { name: "Следующий день" }).click();
    await page.waitForTimeout(400);

    // More sells to meet progression
    for (let i = 0; i < 4; i++) {
      await page.getByRole("button", { name: "Следующий покупатель" }).click();
      await expect(page.getByText("Хочет:")).toBeVisible({ timeout: 10000 });
      await page.getByRole("button", { name: "Обслужить" }).click();
      await page.waitForTimeout(250);
    }

    // Upgrade to STORE (Growth panel)
    await page.getByRole("tab", { name: /Развитие/ }).click();
    const upgradeBtn = page.getByRole("button", { name: /Перейти на уровень/ }).first();
    if (await upgradeBtn.isVisible().catch(() => false)) {
      await upgradeBtn.click();
      await page.waitForTimeout(600);
    }
    // ensure STORE extras appear
    await page.getByRole("tab", { name: /Ассортимент/ }).click();
    await expect(page.getByText("Сливки").first()).toBeVisible({ timeout: 10000 });
    await expect(page.getByText("Печенье").first()).toBeVisible();
    await expect(page.getByText("Сок 1 л").first()).toBeVisible();
    await shot(page, "02-store-assortment.png");

    // Buy new STORE item
    const creamRow = page.locator("tr", { hasText: "Сливки" }).first();
    await creamRow.getByRole("button", { name: "Закупить" }).click();
    await page.waitForTimeout(300);

    // Simulate
    await page.getByRole("tab", { name: /Развитие/ }).click();
    const simBtn = page.getByRole("button", { name: "Запустить симуляцию" });
    if (await simBtn.isVisible().catch(()=>false)) {
      await simBtn.click();
      await page.waitForTimeout(1200);
    }

    // Push to CHAIN
    for (let i = 0; i < 10; i++) {
      await page.getByRole("tab", { name: /Магазин/ }).click();
      const up = page.getByRole("button", { name: /Перейти/ }).first();
      if (await up.isVisible().catch(() => false)) { await up.click(); await page.waitForTimeout(400); }
      await page.getByRole("button", { name: "Следующий день" }).click();
      await page.waitForTimeout(250);
      const up2 = page.getByRole("button", { name: /Перейти/ }).first();
      if (await up2.isVisible().catch(() => false)) { await up2.click(); await page.waitForTimeout(400); }
      const openBranch = page.getByRole("button", { name: /Открыть филиал/ }).first();
      if (await openBranch.isVisible().catch(() => false)) {
        // open up to 2 branches
        await openBranch.click(); await page.waitForTimeout(400);
        const openBranch2 = page.getByRole("button", { name: /Открыть филиал/ }).first();
        if (await openBranch2.isVisible().catch(() => false)) { await openBranch2.click(); await page.waitForTimeout(400); }
        break;
      }
    }
    await shot(page, "03-chain.png");

    // Switch branches
    const picker = page.locator(".store-picker__select");
    const options = await picker.locator("option").allTextContents();
    if (options.length >= 2) {
      await picker.selectOption({ index: 1 });
      await page.waitForTimeout(400);
      await shot(page, "04-branch-switched.png");
      await picker.selectOption({ index: 0 });
      await page.waitForTimeout(300);
    }

    // Finance/history screenshots
    await page.getByRole("tab", { name: /Финансы/ }).click();
    await expect(page.locator("body")).toContainText(/Баланс|Выручка|Прибыль/);
    await shot(page, "05-finance.png");
    await page.getByRole("tab", { name: /История/ }).click();
    await expect(page.locator("body")).toContainText(/Продажа|Закупка|Расход|Симуляция|Переход/);
    await shot(page, "06-history.png");

    // Reload persistence
    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(page.getByText("Демо-режим").first()).toBeVisible({ timeout: 15000 });
    await shot(page, "07-after-reload.png");

    // Reset demo
    await page.getByRole("button", { name: "Сбросить демо" }).click();
    await expect(page.locator("body")).toContainText(/Демо сброшено/);
    await shot(page, "08-after-reset.png");

    const bad = pageErrors.filter(e => !/favicon|ERR_CONNECTION_REFUSED|net::ERR/i.test(e));
    expect(mutating, `Mutating API requests: ${mutating.join(", ")}`).toEqual([]);
    expect(bad, `Page errors: ${bad.join(" | ")}`).toEqual([]);
    expect(options.length).toBeGreaterThanOrEqual(1);
  });

  test("mobile 390x844", async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    const mutating: string[] = [];
    page.on("request", (req) => { const m=req.method(), url=req.url(); if (url.includes("/api/") && ["POST","PUT","PATCH","DELETE"].includes(m)) mutating.push(`${m} ${url}`); });
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await page.getByRole("button", { name: "Демо-режим" }).first().click();
    await expect(page.getByText("Демо-режим").first()).toBeVisible();
    await expect(page.locator(".store-picker__select")).toContainText("Ларёк у метро");
    await page.screenshot({ path: path.join(outDir, "09-mobile-390x844.png"), fullPage: true });
    const hasHScroll = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 2);
    expect(hasHScroll, "horizontal scroll on 390x844").toBeFalsy();
    expect(mutating).toEqual([]);
    await context.close();
  });

  test("mobile 360x800", async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 360, height: 800 } });
    const page = await context.newPage();
    const mutating: string[] = [];
    page.on("request", (req) => { const m=req.method(), url=req.url(); if (url.includes("/api/") && ["POST","PUT","PATCH","DELETE"].includes(m)) mutating.push(`${m} ${url}`); });
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await page.getByRole("button", { name: "Демо-режим" }).first().click();
    await expect(page.getByText("Демо-режим").first()).toBeVisible();
    await page.screenshot({ path: path.join(outDir, "10-mobile-360x800.png"), fullPage: true });
    const hasHScroll = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 2);
    expect(hasHScroll, "horizontal scroll on 360x800").toBeFalsy();
    expect(mutating).toEqual([]);
    await context.close();
  });
});
