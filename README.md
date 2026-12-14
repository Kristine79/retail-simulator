# Retail Simulator — «От ларька до торговой сети»

Браузерная игра-симулятор управления розничным бизнесом: игрок начинает с ларька, закупает товары, обслуживает покупателей, управляет финансами и развивает бизнес до магазина и торговой сети.

> Статус: в разработке (P0). Документ будет дополняться по мере реализации.

## Стек
- Frontend: React + TypeScript + Vite + Tailwind CSS + Recharts
- Backend: Node.js + TypeScript + Express (REST API)
- БД: Neon PostgreSQL + Prisma ORM (миграции + seed)
- Тесты: Vitest (unit/integration), Playwright (e2e UI)

## Структура
См. `docs/` и исходники `client/`, `server/`, `shared/`.

## Переменные окружения
Скопируйте `.env.example` в `.env` и задайте значения для Neon PostgreSQL (`DATABASE_URL`, `DIRECT_URL`). Реальные секреты в репозиторий не коммитятся.

## Локальный запуск
1. Установить зависимости: `npm install`
2. Создать `.env` (см. `.env.example`) и указать Neon `DATABASE_URL` / `DIRECT_URL`
3. Сгенерировать Prisma Client: `npm run db:generate`
4. Применить миграции: `npm run db:migrate`
5. Заполнить начальные данные: `npm run db:seed`
6. Запустить dev: `npm run dev` (client: 5173, server: 3001)

## Ручной импорт в Vercel
1. В Vercel: **Add New Project** → импортировать репозиторий `Kristine79/retail-simulator`.
2. Framework Preset: **Other** (или Vite — но корень монорепо; `vercel.json` уже настроен).
3. Root Directory: оставить корень репозитория (`/`).
4. Build/Output настраиваются из `vercel.json`:
   - Install: `npm install`
   - Build: `npm run build:vercel`
   - Output: `client/dist`
5. В Environment Variables (Project Settings) добавить:
   - `DATABASE_URL` — Neon pooled connection string
   - `DIRECT_URL` — Neon direct connection string
   - `CLIENT_ORIGIN` — домен Vercel (опционально)
   - `NODE_ENV=production`
6. После первого деплоя применить миграции **вручную/контролируемо** (не в runtime):  
   `npm run db:deploy -w server` (локально с prod env) или через CI/отдельный шаг.
7. Затем выполнить seed (однократно, при необходимости): `npm run db:seed -w server`.

> Важно: миграции не запускаются автоматически при запросах. Игровое состояние хранится в Neon PostgreSQL, не в памяти функций.

## Финансовая модель (зафиксировано)
- Деньги хранятся целыми в **копейках** (`BIGINT` в PostgreSQL / `BigInt` в Prisma) для поддержки масштабирования до торговой сети.
- API сериализует денежные значения безопасно (без потери точности JS number).
- Себестоимость: средневзвешенная стоимость (WAC).
- Формулы:
  - Выручка = сумма продаж
  - Себестоимость продаж (COGS) = себестоимость проданных товаров по WAC на момент продажи
  - Валовая прибыль = Выручка − COGS
  - Чистая прибыль = Валовая прибыль − Операционные расходы
  - Баланс = Начальный баланс + Продажи − Закупки − Операционные расходы − Личные изъятия

## История AI
См. `docs/ai-history/`.
