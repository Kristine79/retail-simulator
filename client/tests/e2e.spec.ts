import { test, expect } from "@playwright/test";

test("P0 game flow smoke", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("Retail Simulator")).toBeVisible();
  await expect(page.getByText("Баланс", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("Вода E2E").first()).toBeVisible();

  // Next customer
  await page.getByRole("button", { name: "Следующий покупатель" }).click();
  await expect(page.getByText("Хочет:")).toBeVisible({ timeout: 10000 });
  const serveBtn = page.getByRole("button", { name: "Обслужить" });
  await expect(serveBtn).toBeEnabled({ timeout: 10000 });
  await serveBtn.click();
  // wait for either notice or visit resolved
  await expect(page.locator("body")).toContainText(/Продажа проведена|Частично обслужено|Упущенный спрос зафиксирован|Покупатель ушёл|У прилавка пока никого/, { timeout: 15000 });

  // Purchase
  const row = page.locator("tr", { hasText: "Хлеб E2E" });
  await row.getByRole("spinbutton").fill("2");
  const buyBtn = row.getByRole("button", { name: "Закупить" });
  await expect(buyBtn).toBeEnabled({ timeout: 10000 });
  await buyBtn.click();
  await expect(page.getByText(/Закупка проведена/)).toBeVisible({ timeout: 10000 });

  // Change price
  const waterRow = page.locator("tr", { hasText: "Вода E2E" });
  const priceInput = waterRow.locator("input").first();
  await priceInput.fill("40.00");
  const okBtn = waterRow.getByRole("button", { name: "OK" });
  await expect(okBtn).toBeEnabled({ timeout: 10000 });
  await okBtn.click();
  await expect(page.getByText("Цена обновлена")).toBeVisible({ timeout: 10000 });

  // Expense
  await page.getByPlaceholder("Сумма, ₽").first().fill("50.00");
  const expenseBtn = page.getByRole("button", { name: "Добавить расход" });
  await expect(expenseBtn).toBeEnabled({ timeout: 10000 });
  await expenseBtn.click();
  await expect(page.getByText("Операционный расход записан")).toBeVisible({ timeout: 10000 });

  // Withdrawal
  await page.getByPlaceholder("Сумма, ₽").nth(1).fill("10.00");
  const wdBtn = page.getByRole("button", { name: "Забрать" });
  await expect(wdBtn).toBeEnabled({ timeout: 10000 });
  await wdBtn.click();
  await expect(page.getByText("Личное изъятие выполнено")).toBeVisible({ timeout: 10000 });

  // History
  await page.getByRole("button", { name: "История" }).click();
  await expect(page.getByText("История операций")).toBeVisible({ timeout: 10000 });
  await expect(page.locator("body")).toContainText(/Закупка|Продажа|Операционный расход|Изъятие владельца/);

  // Finance
  await page.getByRole("button", { name: "Финансы" }).click();
  await expect(page.getByText("Сверка (ledger)")).toBeVisible({ timeout: 10000 });
  await expect(page.getByText("Сверка сошлась")).toBeVisible({ timeout: 10000 });

  // Reload persistence
  await page.reload();
  await expect(page.getByText("Retail Simulator")).toBeVisible({ timeout: 10000 });
  await expect(page.getByText("Вода E2E").first()).toBeVisible({ timeout: 10000 });
});
