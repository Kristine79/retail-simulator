# Retail Simulator — «От ларька до торговой сети»

Браузерная игра-симулятор управления розничным бизнесом. Игрок управляет ларьком: закупает товары, обслуживает покупателей, контролирует остатки и деньги, видит финансы и историю операций. Состояние хранится в Neon PostgreSQL и восстанавливается после перезапуска.

## Стек
- Frontend: React + TypeScript + Vite + Tailwind CSS
- Backend: Node.js + TypeScript + Express (REST API)
- БД: Neon PostgreSQL + Prisma ORM (миграции + seed)
- Тесты: Vitest (unit/integration), Playwright (E2E)

## Структура
```text
retail-simulator/
  client/                 # React UI (только /api/*)
    src/ components/ pages/ features/ hooks/ services/ types/ utils/
    tests/                # Playwright E2E
  server/                 # Express API + бизнес-логика + Prisma
    src/
      routes/             # HTTP-слой
      services/           # Бизнес-логика (транзакции)
      validators/         # Zod DTO
      middleware/ db/ utils/
    prisma/               # schema.prisma, migrations/, seed.ts
    tests/                # Vitest
  shared/types/           # Общие типы
  docs/ai-history/        # История работы с AI
  docs/screenshots/       # Скриншоты
  vercel.json             # Vercel services config
```

## Требования
- Node.js >= 20
- npm
- Доступ к Neon PostgreSQL (DATABASE_URL + DIRECT_URL)

## Настройка окружения
1. Скопируйте `.env.example` в `server/.env` (или `.env` в корне) и заполните:
   - `DATABASE_URL` — Neon pooled connection string (runtime)
   - `DIRECT_URL` — Neon direct connection string (migrations)
2. Реальные секреты не коммитьте (`.env` игнорируется).

## Установка и запуск (локально)
```bash
npm install
npm run db:generate
npm run db:migrate
npm run db:seed
npm run dev
```
- Client: http://localhost:5173
- Server: http://localhost:3001

## Команды
```bash
npm run dev            # client + server
npm run db:generate    # prisma generate
npm run db:migrate     # prisma migrate dev (dev)
npm run db:deploy      # prisma migrate deploy (prod/Neon)
npm run db:seed        # seed начальной игры
npm run test           # vitest (server)
npm run build          # build shared+server+client
```

## База данных / Prisma
- Схема: `server/prisma/schema.prisma`
- Миграции: `server/prisma/migrations/`
- Seed: `server/prisma/seed.ts` (создаёт начальную игру: ларёк, стартовый капитал, товары, начальные остатки, покупателей)

**Важно:** seed/reset — это явное действие (команда или `POST /api/game/reset` из UI с подтверждением). При обычном старте приложения seed **не** запускается.

## REST API (основное)
- `GET /api/game` — текущее состояние игры
- `POST /api/game/reset` — новая игра (с подтверждением на UI)
- `GET /api/stores?gameId=...` / `GET /api/stores/:id/inventory`
- `GET /api/products`, `PATCH /api/products/:id`
- `POST /api/purchases` — закупка
- `POST /api/sales` — продажа (в т.ч. частичное обслуживание)
- `POST /api/expenses` — операционный расход
- `POST /api/withdrawals` — личное изъятие
- `GET /api/operations` — история (фильтры/пагинация)
- `GET /api/finance` — финансы + сверка
- `POST /api/customers/next`, `GET /api/customers/visits`

Критичные POST поддерживают `Idempotency-Key`.

## Финансовая модель
- Деньги хранятся в **копейках** (`BIGINT` в PostgreSQL / Prisma `BigInt`). JSON возвращает строки.
- Себестоимость: **WAC (средневзвешенная)**. `newAvg = roundHalfUp((oldAvg*oldQty + newUnitCost*newQty)/(oldQty+newQty))`.
- Формулы:
  - Выручка = сумма продаж
  - COGS = себестоимость проданных товаров по WAC на момент продажи
  - Валовая прибыль = Выручка − COGS
  - Чистая прибыль = Валовая прибыль − Операционные расходы
  - Баланс = Начальный баланс + Продажи − Закупки − Операционные расходы − Личные изъятия
- Закупка уменьшает баланс и увеличивает запас (не расход прибыли). В прибыль попадает COGS проданного.
- Личное изъятие уменьшает баланс, но не является расходом и не уменьшает прибыль.
- Начальное состояние фиксируется операциями `OPENING_BALANCE` и `INITIAL_STOCK` (стартовый набор не списывает баланс повторно).

## Игровые механики (P0)
- Визуальная сцена ларька, полки, покупатели.
- «Следующий покупатель» → визит с запросом товара/кол-ва.
- Обслуживание: продажа через транзакцию; при нехватке — частичная продажа + фиксация unmet demand; при нуле — покупатель уходит, unmet demand фиксируется.
- Закупка, смена цены, операционные расходы, личные изъятия.
- История операций (фильтры/пагинация/детали) и фин. сверка.
- Сохранение в Neon, восстановление после перезагрузки.

## Проверки
```bash
# server
cd server
npx vitest run
npx tsc --noEmit

# client
cd ../client
npx tsc --noEmit
npm run build
npx playwright test
```

## Vercel (manual import)
Репозиторий настроен для Vercel Services (`vercel.json`): `client` (Vite) + `server` (Express).  
В Vercel Project добавить env: `DATABASE_URL`, `DIRECT_URL` (и при необходимости `NODE_ENV=production`).  
Миграции применять отдельно: `npm run db:deploy -w server`.

## Ограничения / известные проблемы
- P1/P2 не реализованы: автоматизация закупок, адаптация спроса, массовая симуляция, развитие этапов, торговая сеть.
- `POST /api/game/reset` сейчас выполняет полный reset через seed (пересоздаёт начальное состояние). Его нужно использовать только осознанно; endpoint не вызывается автоматически при старте.
- Баланс хранится на уровне Game (для P0 достаточно); для P2 «баланс филиала» потребуется расширение модели.
- E2E покрывает основной smoke-сценарий; расширенные браузерные кейсы можно дополнять.
- Для полной изоляции тестов от ручных данных рекомендуется отдельная test-БД.

## AI history
См. `docs/ai-history/`.
