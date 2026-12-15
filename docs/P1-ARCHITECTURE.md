# P1.0 Architecture (Final Draft for Approval) — Retail Simulator

> Статус: **архитектурный проект (без реализации)**.  
> Основание: анализ текущего кода, Prisma-схемы, миграций, тестов, README и `docs/ai-history/*`.  
> Ограничение: код/Prisma/migrations/Neon/Git/deploy не менялись. Этот документ — только проектирование.

---

## A. Краткий список принятых архитектурных решений (P1.0)

1. **`Game.balance` — единственный реальный денежный баланс компании.** Независимые реальные `Store.cashBalance` не добавляются.
2. **Аналитический регистр распределения денежных средств обязателен:** `CashAccount` (`RESERVE` + `STORE` на магазин) + append-only `CashAllocationEntry`. `CashAccount.balance` — кэш, источник истины — журнал `CashAllocationEntry`.
3. **`CashTransfer` перемещает средства только между аналитическими счетами** и не меняет `Game.balance`. Для каждого transfer создаются 2 journal entries (OUT/IN).
4. **Начальное распределение P0 выполняется snapshot-backfill на дату перехода (без полного воспроизведения истории движениями):** исторический ledger используется только для расчёта; на каждый allocation account создаётся ровно 1 snapshot entry; сумма allocation balances после backfill = текущему `Game.balance`.
5. **Внешние денежные операции атомарно меняют `Game.balance` и allocation register** по правилам атрибуции (store/reserve). При недостатке allocation магазина допускается auto-funding из `RESERVE` (если включён и средств достаточно) в той же транзакции; иначе `INSUFFICIENT_ALLOCATION`.
6. **`StoreProductPrice` входит в P1.1.** Базовая цена — `Product.sellingPrice` (fallback). Цена магазина влияет только на будущие продажи. Фактическая цена фиксируется в `SaleItem.unitPrice`.
7. **`Game.currentDay` (Int, default 0) — контракт P1.** Все новые P1-операции/события получают `gameDay`. Переход дня централизован (`advanceGameDay`), идемпотентен и защищён от повторной обработки.
8. **Симуляция использует ту же бизнес-экономику** (sale/purchase/expense cores, WAC, ledger). Симуляция детерминирована по seed/config snapshot.
9. **Возобновление симуляции безопасно:** day/run имеют статусы, шаги идемпотентны по business keys; частично обработанный день продолжается с первого необработанного шага без дублей визитов/продаж/закупок.
10. **Адаптация спроса влияет только на будущее** (пишет параметры/логи, не меняет прошлые операции).
11. **Без лишней инфраструктуры:** без Redis/очередей/микросервисов. Фоновые worker'ы не обязательны для P1.

---

## 1. Анализ существующего P0 (факт)

### 1.1. Что уже работает и переиспользуется
- **Деньги/ledger:** `Game.balance` (BigInt kopecks), `Operation` (type, amount, balanceBefore/After, idempotencyKey unique), reconciliation в `finance.service.ts`.
- **Транзакции/идемпотентность:** `purchase/sale/expense/withdrawal` — Serializable transaction + idempotency key + обработка P2002/P2034.
- **WAC/COGS:** `calcWac` при закупке; `SaleItem.unitCost/totalCost` snapshot при продаже; revenue меняет баланс, COGS — расчётный.
- **Частичное обслуживание:** `sale.service.ts` (`allowPartial`) создаёт SALE + UNMET_DEMAND, обновляет visit.
- **API/UI:** game/stores/products/purchases/sales/expenses/withdrawals/operations/finance/customers; UI-магазин/финансы/история.
- **Задел в схеме:** `AutomationRule/Log`, `AdaptationParameter/Log`, `GameEvent`, enum'ы `AUTOMATION_PURCHASE/UNMET_DEMAND/SYSTEM`, стадии `KIOSK/STORE/CHAIN`.

### 1.2. Компоненты по статусу
| Статус | Компоненты |
|---|---|
| Без изменений | `money.ts`, `bigint-json.ts`, `prisma-errors.ts`, `error-handler.ts`, Zod-паттерн, чтение inventory/products/operations |
| Расширить | `sale.service.ts`, `purchase.service.ts`, `customer.service.ts`, `finance.service.ts`, `game/store.service.ts`, routes/validators/client API/UI |
| Новые (P1) | progression, simulation, demand, automation, adaptation, cash-allocation, report services + новые routes/UI |

### 1.3. Наблюдения
- `reset` сейчас scoped по `gameId` (безопаснее, чем старое описание в ai-history).
- Текущий `finance` при storeId фильтре сверяет store-scope с глобальным `Game.balance` — для P1 разделяем company cash / allocation / store P&L.
- `Product.sellingPrice` глобальный — решается `StoreProductPrice` в P1.1.
- Нет игрового дня — вводится `Game.currentDay`.

---

## 2. Целевая архитектура P1

### 2.1. Принципы
- Одна экономика для ручной игры, симуляции и автозаказа.
- Ledger-first + append-only журналы.
- Additive schema.
- Детерминированная идемпотентность.
- Явный игровой день.
- Адаптация только в будущее.

### 2.2. Слои
```text
UI -> API (Zod/idempotency) -> Application services -> Domain services -> Prisma/DB
```

### 2.3. Границы транзакций
| Сценарий | Граница |
|---|---|
| Sale/Purchase/Expense/Withdrawal | 1 транзакция: Operation + документ + inventory + Game.balance + allocation entry(ies) + CashAccount кэши |
| Auto-funding + операция магазина | 1 транзакция: funding transfer/entries + основная операция |
| CashTransfer | 1 транзакция: transfer + 2 allocation entries + 2 Operations (TRANSFER_OUT/IN) + 2 CashAccount кэша; Game.balance не меняется |
| Визит симуляции | 1 транзакция на визит/продажу |
| День симуляции | Оркестрация вне одной длинной транзакции; шаги транзакционные |
| Simulation run | Не одна транзакция; состояние в run/day/step logs |

---

## 3. Финансовая модель сети (обязательная)

### 3.1. Каноническое правило
- `Game.balance` — единственный реальный денежный баланс компании.
- `Store.cashBalance` (реальный, на Store) **не добавляется**.
- Allocation register — аналитический слой распределения company cash.

### 3.2. Структура регистра

**CashAccount** (аналитический счёт, денормализованный кэш):
| Поле | Описание |
|---|---|
| id | PK |
| gameId | Игра |
| storeId? | NULL для RESERVE |
| accountType | `RESERVE` / `STORE` |
| balance | BigInt копейки (кэш) |
| updatedAt | timestamp |

Ограничения: unique `(gameId, accountType, storeId)`; один RESERVE на игру; один STORE account на store.

**CashAllocationEntry** (обязательный append-only журнал, источник истины):
| Поле | Описание |
|---|---|
| id | PK |
| gameId | Игра |
| cashAccountId | Счёт |
| counterpartyAccountId? | Второй счёт (transfer/funding) |
| operationId? | Связь с Operation |
| transferId? | Связь с CashTransfer |
| entryType | `EXTERNAL_IN` / `EXTERNAL_OUT` / `TRANSFER_IN` / `TRANSFER_OUT` / `FUNDING_IN` / `FUNDING_OUT` / `BACKFILL` |
| direction | `IN` / `OUT` |
| amount | BigInt > 0 |
| balanceBefore | BigInt |
| balanceAfter | BigInt |
| gameDay | Int? |
| source | `MANUAL` / `SIMULATION` / `AUTOMATION` / `SYSTEM` |
| idempotencyKey | unique (обязателен для системных/повторяемых шагов) |
| metadata | Json? |
| createdAt | DateTime |

Правило: записи только создаются. UPDATE/DELETE запрещены бизнес-логикой. Любая корректировка — новой compensating entry (в P1 не планируется, кроме явного admin repair процесса вне runtime).

**CashTransfer**:
| Поле | Описание |
|---|---|
| id | PK |
| gameId | Игра |
| fromAccountId / toAccountId | Аналитические счета |
| amount | BigInt > 0 |
| reason | текст/код |
| transferType | `MANUAL` / `SYSTEM_FUNDING` |
| operationId? | связь с операцией, вызвавшей funding |
| idempotencyKey | unique |
| gameDay | Int? |
| createdAt | DateTime |

### 3.3. Начальное распределение P0 (backfill) — финальный контракт

Цель: перейти на allocation-модель без изменения `Game.balance` и без двойного учёта.

#### 3.3.1. Выбранный алгоритм (исключает двойной учёт)

Выбран **один алгоритм: snapshot на дату перехода** (не полное воспроизведение истории движениями).

- Исторический Operation ledger используется **только как источник расчёта** начальных остатков.
- Backfill **не создаёт** исторические allocation entries по каждой старой Operation.
- Backfill создаёт **ровно одну итоговую snapshot-entry на каждый CashAccount** (RESERVE и каждый STORE account существующей игры).
- Полное воспроизведение истории как альтернативный режим **не используется в P1.0** (может рассматриваться отдельно только как read-only отчёт, но не как запись в журнал).

Это исключает двойной учёт: суммы применяются один раз — через snapshot entries.

#### 3.3.2. Расчёт начальных остатков RESERVE и STORE

Вход: текущее `Game.balance` (реальный, канонический), список stores игры, исторические Operations.

1. `companyBalance = Game.balance` (не менять).
2. Для каждого store вычислить `storeNet` из исторических денежных Operations с `storeId = store.id`:
   - `+amount` для `SALE`, `OPENING_BALANCE` (если запись исторически атрибутирована store);
   - `-amount` для `PURCHASE`, `AUTOMATION_PURCHASE`, `OPERATING_EXPENSE`, `OWNER_WITHDRAWAL`, `EXPANSION_EXPENSE`;
   - `0` для `INITIAL_STOCK`, `UNMET_DEMAND`, `SYSTEM`, `TRANSFER_IN/OUT` (будущие типы, если появятся).
3. Для RESERVE вычислить `reserveNet` из денежных Operations без storeId (включая OPENING_BALANCE без storeId).
4. Контрольная сумма до нормализации: `reserveNet + sum(storeNet) == companyBalance`.
   - Если не равна (расхождение ledger) — backfill **не выполняется**, фиксируется ошибка `BACKFILL_RECONCILIATION_MISMATCH`.
5. Нормализация исторического дефицита STORE (см. 3.3.3).
6. Итог: `reserveBalance` и `storeBalance[]` — начальные остатки allocation-счетов.

#### 3.3.3. Исторический дефицит STORE и финансирование из RESERVE

Если `storeNet < 0` для магазина (исторически расходы/закупки превышали allocation без явной модели), это означает неявное финансирование из общего кэша.

Нормализация (детерминированная, только в расчёте backfill):
- `deficit_i = max(0, -storeNet_i)`
- `storeBalance_i = max(0, storeNet_i)`
- `totalDeficit = sum(deficit_i)`
- `reserveBalance = reserveNet - totalDeficit`

Проверки:
- Если `reserveBalance < 0` — backfill **не выполняется** (`BACKFILL_NEGATIVE_RESERVE`), требуется ручной разбор данных.
- Итоговая сумма сохраняется: `reserveBalance + sum(storeBalance_i) == reserveNet + sum(storeNet_i) == companyBalance`.

В metadata snapshot-entry STORE записывается `historicalNet`, `fundingFromReserve=deficit_i`, `calculatedBalance=storeBalance_i`; в RESERVE — `historicalNet`, `totalFundingToStores=totalDeficit`. Это объясняет нормализацию без создания второго набора движений.

#### 3.3.4. Атомарность backfill для одной игры

Backfill выполняется как **одна DB-транзакция** (Serializable) на игру:

1. Проверить precondition: для game нет успешного backfill marker/snapshot entries и нет непустого allocation state.
2. Прочитать `Game.balance`, stores, денежные агрегаты Operations.
3. Рассчитать остатки и пройти reconciliation checks.
4. Создать/получить `CashAccount` RESERVE.
5. Создать/получить `CashAccount` STORE для каждой store.
6. Вставить **ровно 1 snapshot entry на account** с детерминированным idempotency key.
7. Установить `CashAccount.balance = snapshot.balanceAfter` (кэш).
8. Записать audit marker (`GameEvent`/metadata) `P1_ALLOCATION_BACKFILL_APPLIED`.

При любой ошибке транзакция откатывается целиком — частично применённого состояния не остаётся.

#### 3.3.5. Повторный запуск backfill (успешный / частично завершённый)

- **После успешного выполнения:** повторный запуск находит существующие snapshot keys `alloc-backfill:${gameId}:${accountId}:snapshot` и возвращает существующий результат (no-op). Новые entries не создаются.
- **После частично завершённого выполнения:** частичного состояния быть не должно, так как backfill атомарен (транзакция). Если транзакция оборвалась — откат.
- **Защита от гонки:** уникальность `CashAllocationEntry.idempotencyKey` + уникальность `CashAccount(gameId, accountType, storeId)` + Serializable transaction предотвращают двойное создание.
- **Если данные игры изменились после успешного backfill:** повторный backfill **не пересчитывает** и не перезаписывает snapshot. Allocation дальше ведётся обычными P1 движениями. Ручной repair — только отдельной админ-процедурой вне P1 runtime.

#### 3.3.6. Проверка равенства суммы allocation-счетов Game.balance

Проверки выполняются до commit и после read-verification:

- `companyBalance == Game.balance` (значение не изменилось).
- `reserveBalance + sum(storeBalance_i) == companyBalance`.
- Для каждой snapshot entry: `balanceBefore == 0`, `balanceAfter == calculatedBalance`.
- `SUM(balanceAfter) по snapshot entries игры == companyBalance`.
- После записи: `SUM(CashAccount.balance) WHERE gameId=? == Game.balance`.
- Journal==cache: для каждого account `balance == last(balanceAfter)`.

Если любая проверка не проходит — ошибка, транзакция не коммитится.


### 3.4. Правила изменения аналитических счетов

| Операция | Game.balance (реальный) | Allocation register | Примечание |
|---|---:|---:|---|
| Продажа (SALE) | `+revenue` | `STORE(store) +revenue` | EXTERNAL_IN |
| Закупка (PURCHASE / AUTOMATION_PURCHASE) | `-cost` | `STORE(store) -cost` | EXTERNAL_OUT; при нехватке allocation — funding rule |
| Операционный расход с storeId | `-amount` | `STORE(store) -amount` | EXTERNAL_OUT |
| Операционный расход без storeId | `-amount` | `RESERVE -amount` | EXTERNAL_OUT |
| Личное изъятие (OWNER_WITHDRAWAL) | `-amount` | default `RESERVE -amount`; если явно из точки — `STORE(store) -amount` | EXTERNAL_OUT; политика default фиксирована как RESERVE |
| Расширение/открытие филиала (EXPANSION_EXPENSE) | `-amount` | `RESERVE -amount` | EXTERNAL_OUT |
| Внутренний перевод (CashTransfer) | `0` | source `-amount`, target `+amount` | TRANSFER_OUT/IN |
| Auto-funding магазина | `0` | `RESERVE -amount`, `STORE +amount` | FUNDING_OUT/IN, SYSTEM_FUNDING |

Общие правила:
- Внешняя операция = Operation + allocation entry/entries + обновление Game.balance + обновление CashAccount кэша — атомарно.
- Transfer/funding = CashTransfer + 2 entries + обновление 2 CashAccount кэшей — атомарно, Game.balance не трогать.
- Нельзя создавать Operation без соответствующей allocation записи (кроме не-денежных типов, где amount movement = 0).

### 3.5. Финансирование магазина при недостаточности allocation

Сценарий: store allocation меньше суммы денежной операции магазина, но в RESERVE есть деньги.

Политика P1 (config): `autoFundingEnabled = true` по умолчанию.

Алгоритм (внутри той же DB-транзакции):
1. Прочитать/заблокировать STORE и RESERVE accounts.
2. `required = amount - store.balance` (если `store.balance < amount`, иначе 0).
3. Если `required == 0` — funding не нужен.
4. Если `required > 0` и `autoFundingEnabled=true` и `reserve.balance >= required`:
   - создать `CashTransfer(SYSTEM_FUNDING, RESERVE->STORE, required, operationId/context, idempotencyKey=alloc-funding-transfer:${operationId})`;
   - создать 2 entries: `FUNDING_OUT` на RESERVE и `FUNDING_IN` на STORE;
   - обновить кэши RESERVE/STORE;
   - продолжить основную операцию (списание с STORE).
5. Если `required > 0` и условие не выполнено — отклонить основную операцию с `INSUFFICIENT_ALLOCATION` (details: `storeBalance`, `reserveBalance`, `required`, `autoFundingEnabled`). Никаких частичных изменений.

Примечания:
- Auto-funding не меняет `Game.balance`.
- Для SALE funding не нужен.
- Ручной transfer RESERVE->STORE доступен всегда (если средств достаточно).
- Auto-funding логируется как обычный transfer и виден в истории.

### 3.6. Reconciliation

Обязательные проверки:
1. **Company cash:** `Game.balance == opening + sum(external_in) - sum(external_out)` по Operation ledger.
2. **Allocation total:** `reserve.balance + sum(store balances) == Game.balance`.
3. **Journal == cache:** для каждого account `balance == last(balanceAfter)` и `== sum(IN)-sum(OUT)`.
4. **Transfer neutrality:** для каждого transfer `OUT.amount == IN.amount`; суммарный net effect transfer/funding на `Game.balance` = 0.
5. **No missing entries:** каждая денежная Operation имеет соответствующую allocation entry(ies); каждый transfer имеет 2 entries.

При расхождении UI/отчёт помечает состояние как `RECONCILIATION_MISMATCH` (read-only индикатор), runtime не "чинит" silently.

---

## 4. StoreProductPrice (P1.1)

- Модель `StoreProductPrice`: `storeId`, `productId`, `sellingPrice BigInt`, timestamps, unique `(storeId, productId)`.
- Эффективная цена: `storeProductPrice?.sellingPrice ?? product.sellingPrice`.
- Изменение цены создаёт/обновляет только запись магазина.
- Действует только на будущие продажи.
- `SaleItem.unitPrice` фиксирует фактическую цену (уже реализовано) — обязательный инвариант.
- Sale/simulation используют один price resolver.

---

## 5. Игровой день (`Game.currentDay`)

### 5.1. Контракт
- `Game.currentDay Int @default(0)`.
- День 0 — начальное состояние.
- Новые P1 записи получают `gameDay` (`Operation`, `CashAllocationEntry`, `CashTransfer`, `CustomerVisit`, `AutomationLog`, `AdaptationLog`, `SimulationDay`).

### 5.2. Переход дня
`advanceGameDay(gameId, expectedFromDay, idempotencyKey)`:
1. Проверить отсутствие blocking RUNNING simulation (кроме внутреннего вызова runner'а).
2. Условный update: `currentDay = expectedFromDay -> expectedFromDay + 1`.
3. Записать `GameEvent(DAY_ADVANCED, {fromDay,toDay})`.
4. Идемпотентность: `day-advance:${gameId}:${fromDay}->${toDay}`.

### 5.3. Присвоение gameDay
| Действие | gameDay |
|---|---|
| Ручные операции | текущий `Game.currentDay` |
| Симуляция | `SimulationDay.gameDay` |
| Автозаказ конца дня | обрабатываемый день |
| Bootstrap/opening/initial stock | 0 |

### 5.4. Защита от повторной обработки
- `SimulationDay` unique `(simulationRunId, dayIndex)` и `(simulationRunId, gameDay)`.
- Run state machine: `PENDING -> RUNNING -> COMPLETED/FAILED/CANCELLED`.
- Day state machine: `PENDING -> RUNNING -> COMPLETED/FAILED`.
- Повтор day-advance с тем же ключом возвращает существующий результат.

---

## 6. Симуляция, автоматизация, адаптация

### 6.1. Симуляция
Параметры: `gameId, storeIds?, days, seed, intensity, demandProfile, seasonality?, autoPurchaseEnabled?, autoExpensesEnabled?, idempotencyKey`.

Алгоритм дня:
1. Получить/создать `SimulationDay` (idempotent).
2. Сгенерировать визиты детерминированным RNG (`seed+day+store`).
3. Для каждого визита вызвать sale core (allowPartial) с gameDay/run/day.
4. Применить периодические расходы (если включены).
5. Выполнить automation runner (если включено).
6. Сохранить day metrics, статус COMPLETED.
7. Продвинуть `Game.currentDay` по правилу.

Детерминизм: seeded PRNG, фиксированный порядок магазинов/товаров/визитов, config snapshot.

### 6.2. Автоматизация (P1.3)
- Правило: store/product, minStock, mode FIXED_QTY/TO_TARGET, qty/target, isEnabled, cooldown/maxPerDay.
- Проверка: stock < min -> расчёт qty/cost -> проверка allocation/cash (с funding policy) -> purchase core (`AUTOMATION_PURCHASE`) -> AutomationLog.
- Дедуп: `auto:${ruleId}:gameday:${gameDay}:store:${storeId}:product:${productId}` + lastTriggeredGameDay.

### 6.3. Адаптация (P1.4)
- Вход: requested/served/unmet по периоду.
- Формула: clamp(base + alpha*stockoutRate - beta*lowDemandPenalty, min, max).
- Пишет только `AdaptationParameter/Log`.
- Reset возвращает baseCoefficient.
- Применяется только к будущему спросу.

---

## 7. Возобновление частично обработанного дня (обязательно)

### 7.1. Модель статусов
- `SimulationRun`: `PENDING|RUNNING|COMPLETED|FAILED|CANCELLED`.
- `SimulationDay`: `PENDING|RUNNING|COMPLETED|FAILED|SKIPPED`.
- Опционально `SimulationStepLog` (рекомендуется): `runId, dayId, stepType, stepKey, status, metadata`.

`stepType` минимально: `GENERATE_VISITS`, `VISIT_SALE:<visitIndex>`, `DAILY_EXPENSES`, `AUTO_PURCHASE`, `DAY_METRICS`, `DAY_ADVANCE`.

### 7.2. Как определяется следующий необработанный шаг
1. Найти run (status RUNNING/FAILED) и последний day не COMPLETED по `dayIndex`.
2. Если day отсутствует — создать следующий PENDING day.
3. Если day COMPLETED — перейти к `dayIndex+1`.
4. Если day RUNNING/FAILED:
   - загрузить checkpoint/step logs;
   - вычислить первый шаг без успешного idempotent результата;
   - продолжить с него.

Порядок шагов внутри дня фиксирован:
`GENERATE_VISITS -> VISIT_SALE(0..N-1 по visitIndex) -> DAILY_EXPENSES -> AUTO_PURCHASE -> DAY_METRICS -> DAY_ADVANCE -> mark day COMPLETED`.

### 7.3. Защита от дублей
- Визит: idempotency key `sim:${runId}:day:${dayIndex}:visit:${visitIndex}` + unique business key `(simulationRunId, gameDay, visitIndex)` (или эквивалент).
- Продажа/UNMET по визиту: `sim:${runId}:day:${dayIndex}:visit:${visitIndex}:sale|unmet` (Operation idempotency key).
- Автозаказ: `auto:${ruleId}:gameday:${gameDay}:store:${storeId}:product:${productId}`.
- Расходы дня: `sim:${runId}:day:${dayIndex}:expense:${expenseKey}`.
- Day advance: `day-advance:${gameId}:${fromDay}->${toDay}`.

Поведение при resume:
- Если шаг уже завершён (есть step log SUCCESS или существующая операция по key) — пропустить.
- Если операция создана, но step log не записан (сбой между ними) — повторный вызов вернёт existing по idempotency key; затем записать step log SUCCESS.
- Если day частично обработан (например, 7 из 20 визитов), визиты 0..6 будут пропущены по ключам, обработка начнётся с visit 7.

### 7.4. Ограничения
- Новый simulation run для той же игры не стартует, пока есть RUNNING run (или требуется explicit cancel/resume).
- Cancel помечает run CANCELLED и не откатывает уже валидные завершённые операции.
- Resume допустим только с тем же `configSnapshot` и `seed`.

---

## 8. Изменения схемы (проект, additive)

### 8.1. Расширения существующих
- `Game`: `currentDay Int @default(0)`.
- `Operation`: `gameDay Int?`, `simulationRunId?`, `simulationDayId?`, `source?`, `cashTransferId?`.
- `CustomerVisit`: `gameDay?`, `simulationRunId?`, `simulationDayId?`, `visitIndex?`.
- `Store`: `isPrimary Boolean @default(false)`, `openedAt?`, `openingCost BigInt @default(0)`.
- `AutomationRule/Log`, `AdaptationParameter/Log`: поля для day/window/reason/mode/target/cooldown (additive).
- `OperationType`: `TRANSFER_IN`, `TRANSFER_OUT`, `EXPANSION_EXPENSE`.

### 8.2. Новые модели
- `StoreProductPrice` (P1.1).
- `CashAccount`, `CashAllocationEntry` (обязательный журнал), `CashTransfer`.
- `SimulationRun`, `SimulationDay`, опционально `SimulationStepLog`.

### 8.3. Индексы/уникальности
- `CashAllocationEntry.idempotencyKey` unique.
- `CashTransfer.idempotencyKey` unique.
- `CashAccount` unique `(gameId, accountType, storeId)`.
- `StoreProductPrice` unique `(storeId, productId)`.
- `SimulationDay` unique `(simulationRunId, dayIndex)` и `(simulationRunId, gameDay)`.
- Индексы по `gameDay`, `simulationRunId`, `storeId`, `createdAt`.

---

## 9. API (проект, additive)

Существующие endpoints сохраняются.

- Прогрессия: `GET /api/progression`, `POST /api/progression/upgrade`.
- Магазины/цены: `POST /api/stores`, `GET /api/stores/:id/summary`, `GET/PUT /api/stores/:storeId/prices/:productId`.
- Allocation/переводы: `GET /api/cash-accounts?gameId=`, `POST /api/transfers`, `GET /api/transfers?gameId=`.
- Симуляция: `POST /api/simulations`, `GET /api/simulations/:id`, `GET /api/simulations/:id/days`, `POST /api/simulations/:id/resume`, `POST /api/simulations/:id/cancel`.
- День: `POST /api/game/advance-day`.
- Автозаказ: CRUD rules + `POST /api/automation/run` + logs.
- Адаптация: params/recalculate/reset/logs.
- Отчёты: расширение `/api/finance` + `/api/reports/daily` + `/api/reports/network`.

Ошибки P1: `STAGE_LOCKED`, `PROGRESSION_CONDITIONS_NOT_MET`, `INSUFFICIENT_FUNDS`, `INSUFFICIENT_ALLOCATION`, `INSUFFICIENT_STOCK`, `TRANSFER_SAME_ACCOUNT`, `TRANSFER_INVALID_AMOUNT`, `SIMULATION_INVALID_CONFIG`, `SIMULATION_ALREADY_RUNNING`, `DAY_ADVANCE_CONFLICT`, `AUTOMATION_RULE_CONFLICT`, `ADAPTATION_NOT_AVAILABLE`, `RECONCILIATION_MISMATCH`.

---

## 10. UI (игровой, не ERP)

- **Магазин**: текущий экран + выбор магазина + `День N` + эффективная цена магазина.
- **Сеть**: этап, условия, филиалы, резерв/доступно магазину, перевод средств.
- **Симуляция**: параметры, запуск, прогресс, дни, итог, resume/cancel.
- **Автозаказ**: правила, журнал причин.
- **Адаптация**: коэффициенты, история, пересчёт/сброс.
- **Финансы**: компания/магазин, cash, reserve, allocation, P&L, reconciliation.
- **История**: операции + фильтры по gameDay/source/run.

Подписи в UI: «перевод средств» (не меняет общий баланс), «цена действует на будущие продажи», «адаптация влияет только на будущий спрос».

---

## 11. План реализации (после утверждения)

| Этап | Состав | Зависимости | Сложность |
|---|---|---|---:|
| P1.0 | Финал контракта, shared types sync, config, тест-план, feature flags | — | S |
| P1.1 | currentDay, StoreProductPrice, CashAccount/Entry/Transfer, backfill, progression/branch, API/UI сети и цен | P1.0 | L |
| P1.2 | SimulationRun/Day/(StepLog), demand, day runner, resume/cancel, reports, UI | P1.0,P1.1 | L |
| P1.3 | Автозаказ rules/runner/logs/hooks/UI | P1.1,P1.2 | M |
| P1.4 | Адаптация params/recalc/reset/logs/UI | P1.2 | M |
| P1.5 | Консолидация, E2E, docs/AI-history | P1.1–P1.4 | M |

Критический путь: `P1.0 -> P1.1 -> P1.2 -> P1.4 -> P1.5` (P1.3 параллельно после P1.2).

---

## 12. Критерии приёмки (ключевые)

### 12.1. Allocation/Transfer
- **INIT-01**: backfill не меняет `Game.balance`; выбран snapshot-алгоритм (1 snapshot entry на account, без replay истории); `reserve + sum(stores) == Game.balance`; повтор после успеха = no-op; частичное состояние исключено атомарной транзакцией.
- **TR-01**: transfer STORE_A->STORE_B уменьшает A и увеличивает B на сумму; `Game.balance` неизменен; 2 entries + transfer созданы.
- **TR-02**: недостаточный allocation без auto-funding -> `INSUFFICIENT_ALLOCATION`, без частичных изменений.
- **FUND-01**: покупка при недостаточном STORE allocation и достаточном RESERVE (autoFunding=true) -> создаётся funding transfer+entries, затем покупка; `Game.balance` уменьшается только на стоимость покупки.
- **REC-01**: после любой последовательности выполняются reconciliation проверки 1–5.

### 12.2. Цены
- **PRICE-01**: нет store price -> fallback на Product.sellingPrice.
- **PRICE-02**: store price действует только в своём магазине.
- **PRICE-03**: смена цены не меняет старые `SaleItem.unitPrice`; новые продажи используют новую цену.

### 12.3. День/симуляция
- **DAY-01**: ручная операция получает `gameDay = Game.currentDay`.
- **DAY-02**: `advanceGameDay` идемпотентен для одного fromDay->toDay.
- **SIM-01**: одинаковый seed/config/snapshot -> одинаковые агрегаты.
- **SIM-02**: totals run = сумма day metrics; reconciliation ok.
- **RESUME-01**: run FAILED на дне 2 после 7/20 визитов -> resume продолжает с визита 8; визиты 0–7/их продажи/закупки не дублируются.
- **RESUME-02**: повтор уже завершённого шага возвращает existing по idempotency key.

### 12.4. Автоматизация/адаптация
- **AUTO-01**: порог достигнут -> автозакупка + SUCCESS log.
- **AUTO-02**: повтор в тот же gameDay -> SKIPPED/DUPLICATE.
- **AUTO-03**: нехватка средств -> FAILED, без side effects.
- **ADAPT-01**: пересчёт не меняет прошлые продажи/операции/балансы.
- **ADAPT-02**: reset возвращает baseCoefficient и пишет лог.

---

## 13. Вне scope P1
- Redis/очереди/микросервисы.
- Реальные независимые store cash balances.
- Физическая межскладская логистика.
- ML-адаптация.
- Автоматический deploy/migration/reset.

---

## 14. Итог
P1.0 фиксирует модель: единый реальный `Game.balance`, аналитический allocation register (reserve/store) с обязательным append-only журналом, StoreProductPrice с snapshot цены, `Game.currentDay` и безопасное возобновление симуляции. Реализация может начинаться только после вашего явного утверждения этого документа.