# P1.0 Architecture (Final Draft for Approval) — Retail Simulator

> Статус: **архитектурный проект (без реализации)**.  
> Основание: анализ текущего кода, Prisma-схемы, миграций, тестов, README и `docs/ai-history/*`.  
> Ограничение: код/Prisma/migrations/Neon/Git/deploy не менялись. Этот документ — только проектирование.
>
> **Поправки A.2 (аудит P1.1 Rev 3) + решения Rev 4 (D1–D4) + точечная синхронизация Rev 4.1.** Полный перечень — §A.2; поправки помечены в тексте как **(A.2)**. Статус: поправки 1, 3–8 приняты; **поправка 2 (`Game.allocationState`) утверждена владельцем в Rev 4 (D1/OQ-29, вариант A)**. **D2/OQ-09 (вариант C)**: начальное распределение капитала новой игры параметризованное (сумма долей = начальному балансу), без UI в P1.1; конкретные default-значения не назначены и должны быть зафиксированы до P1.1-05 (OQ-09a). **D3/OQ-30**: утверждён `STRICT_V1` (исторические OWNER_WITHDRAWAL/OPERATING_EXPENSE без доказательства источника = `AMBIGUOUS`, авто-backfill запрещён, угадывание/авто-исправление отрицательного RESERVE запрещено; POLICY_V2/V3 не выбраны). **D4/OQ-12**: утверждены API-контракты cash-accounts/transfers (вариант A + уточнения).

### Статус документа (фактическая сверка, 2026-12-17)

Этот документ — **план/проект P1.0 (allocation-register)**. Он **не является описанием полностью реализованной текущей архитектуры**. Фактически реализованный путь развития проекта отличался:

- **Реализовано (подтверждено кодом/тестами):** P0 (ledger/операции/финансы/WAC/частичное обслуживание/UNMET_DEMAND/идемпотентность/scoped reset); P1.1a дни (`Game.currentDay`, advance-day); P1.1b симуляция (seed, Idempotency-Key, резюмируемые шаги); P1.1c автозаказ (правила/логи, дедуп по eventKey/idempotency); P1.1d адаптация спроса (окно 3 завершённых дня, коэффициенты 0.8–1.2, пересчёт от 1.0, reset без удаления истории); P1.2a прогрессия `KIOSK→STORE→CHAIN`; P1.2b филиалы (макс. 3 точки, общий `Game.balance`, отдельные остатки/история/авто/адаптация). Текущие условия прогрессии/стоимость филиала — см. `README.md` и `server/src/services/progression.service.ts` (день>=1 и выручка>=500 ₽ или >=2 продажи; день>=2 и выручка>=2000 ₽; филиал 2000 ₽; без условия по балансу).
- **Не реализовано из этого плана:** `CashAccount/CashAllocationEntry/CashTransfer`, `StoreProductPrice`, `allocationState`/backfill/provisioning, `TRANSFER_IN/OUT/EXPANSION_EXPENSE`, cash-allocation UI/API, SimulationRun/Day/StepLog-модель плана, auto-funding/reserve-store переводы. Текущая модель денег — единый `Game.balance` + ledger `Operation` (без allocation register).
- **Актуальные архитектурные факты:** React+TS+Vite+Tailwind клиент; Node+TS+Express API; PostgreSQL (Neon)+Prisma; маршруты/сервисы/валидаторы/middleware; денежные операции в транзакциях Prisma; идемпотентность по ключам; P2034 при незавершённой операции маппится в HTTP 409 `TRANSACTION_CONFLICT` (error-handler), при этом сервисы сначала пытаются безопасно перечитать по idempotency key.

Ниже сохранён исходный проектный текст P1.0 как полезный артефакт планирования; пункты про allocation register/backfill/transfers следует читать как **не реализованные**.

---

## A. Краткий список принятых архитектурных решений (P1.0)

1. **`Game.balance` — единственный реальный денежный баланс компании.** Независимые реальные `Store.cashBalance` не добавляются.
2. **Аналитический регистр распределения денежных средств обязателен:** `CashAccount` (`RESERVE` + `STORE` на магазин) + append-only `CashAllocationEntry`. `CashAccount.balance` — кэш, источник истины — журнал `CashAllocationEntry`.
3. **`CashTransfer` перемещает средства только между аналитическими счетами** и не меняет `Game.balance`. Для каждого transfer создаются 2 journal entries (OUT/IN).
4. **Начальное распределение P0 выполняется snapshot-backfill на дату перехода (без полного воспроизведения истории движениями):** исторический ledger используется только для расчёта; на каждый allocation account создаётся ровно 1 snapshot entry; сумма allocation balances после backfill = текущему `Game.balance`. **Источник каждой исторической суммы определяется классификацией по доказательствам; недоказуемая сумма блокирует backfill (A.2, §3.3.2).** Новая игра инициализируется provisioning'ом, а не backfill'ом (A.2, §3.3.1, §8.1).
5. **Внешние денежные операции атомарно меняют `Game.balance` и allocation register** по правилам §3.4 (A.2: `storeId` — контекст, счёт — `fundingAccountType`). При недостатке allocation магазина допускается auto-funding из `RESERVE` (только для разрешённых типов операций, §3.5 A.2) в той же транзакции; иначе `INSUFFICIENT_ALLOCATION`.
6. **`StoreProductPrice` входит в P1.1.** Базовая цена — `Product.sellingPrice` (fallback). Цена магазина влияет только на будущие продажи. Фактическая цена фиксируется в `SaleItem.unitPrice`.
7. **`Game.currentDay` (Int, default 0) — контракт P1.** Все новые P1-операции/события получают `gameDay`. Переход дня централизован (`advanceGameDay`), идемпотентен и защищён от повторной обработки.
8. **Симуляция использует ту же бизнес-экономику** (sale/purchase/expense cores, WAC, ledger). Симуляция детерминирована по seed/config snapshot.
9. **Возобновление симуляции безопасно:** day/run имеют статусы, шаги идемпотентны по business keys; частично обработанный день продолжается с первого необработанного шага без дублей визитов/продаж/закупок.
10. **Адаптация спроса влияет только на будущее** (пишет параметры/логи, не меняет прошлые операции).
11. **Без лишней инфраструктуры:** без Redis/очередей/микросервисов. Фоновые worker'ы не обязательны для P1.

---

## A.2. Поправки к P1.0 (аудит P1.1 Rev 3) и решения Rev 4 (D1–D4)

Поправки меняют формулировки P1.0, но не базовую модель (`Game.balance` — единственный реальный баланс, allocation register — аналитический слой, append-only журнал).

| № | Было (P1.0) | Стало (A.2) | Причина |
|---|---|---|---|
| 1 | §3.3.2: начальные остатки считаются по `storeId` записи; `storeId = null` → RESERVE | Каждая историческая `Operation` классифицируется отдельно по типу, назначению, связям и другим достоверным признакам. `storeId` сам по себе **не** доказательство. Недоказуемое → `AMBIGUOUS`, backfill останавливается и формирует отчёт; автоматический перенос в `RESERVE` запрещён | `Operation.storeId`, `Expense.storeId`, `OwnerWithdrawal.storeId` объявлены `onDelete: SetNull`, а `Store` не хранит признак удаления: `null` означает «либо уровень компании, либо магазин удалён», и различить это невозможно |
| 2 | §3.3.1/§3.3.4: единственный способ инициализации — snapshot-backfill | **D1 (утверждено):** два режима: `BACKFILLED` (существующая игра, snapshot) и `PROVISIONED` (новая игра, счета и начальные записи создаются в транзакции создания). Состояние хранится в `Game.allocationState` (enum-поле, fail-closed, default `NOT_INITIALIZED`); денежные операции разрешены при `BACKFILLED` и `PROVISIONED`, запрещены при `NOT_INITIALIZED`. Состояние не заменяется наличием `CashAccount` и не выводится из `GameEvent`. | Новая игра не имеет истории и не должна блокироваться из-за отсутствия backfill-маркера |
| 3 | §3.4: операционный расход со `storeId` → `STORE(store)` | Для новых операций `storeId` — **контекст**, счёт списания задаётся `fundingAccountType` (`RESERVE`/`STORE`). `OPERATING_EXPENSE` без параметра → `RESERVE`; `OWNER_WITHDRAWAL` без параметра → `RESERVE` (наличие `storeId` не означает STORE); `PURCHASE`/`SALE` — всегда `STORE(storeId)` | `storeId` в P0 — контекст, а не доказательство источника; смешение полей приводило к неявному списанию из магазина |
| 4 | §3.5: `autoFundingEnabled = true` по умолчанию для всех операций магазина | Auto-funding разрешён только для `PURCHASE`/`AUTOMATION_PURCHASE`; для `OWNER_WITHDRAWAL` запрещён всегда; для `OPERATING_EXPENSE` запрещён на этапе P1.1; внутренний перевод — отдельная операция | Расход и личное изъятие не должны молча «подтягивать» резерв |
| 5 | §8/§9: `gameId` неявен; P0 выбирает игру `findFirst(orderBy createdAt desc)` | `gameId` обязателен для всех денежных операций; эвристический выбор игры запрещён | Операция могла попасть в чужую игру |
| 6 | §3.2/§3.6: `amount > 0`; проверка 5 «каждая денежная Operation имеет entry» | `BACKFILL`-запись допускает `amount = 0` (snapshot нулевого счёта); проверка 5 применяется к операциям после границы инициализации (`BACKFILLED`) либо ко всем (`PROVISIONED`) | Иначе невозможно одновременно выполнить «счёт обязателен» и «amount > 0» |
| 7 | §8.1: `Store.isPrimary/openedAt/openingCost`, `OperationType.EXPANSION_EXPENSE` входят в схему P1.1 | В P1.1 **не добавляются**: относятся к progression, правила которого не утверждены (OQ-14) | Поле и тип операции без работающего правила создают ложное ощущение готовности |
| 8 | §8/§11: тестовая инфраструктура не описана | Тесты и миграции — только на отдельной test-БД, обязательные `TEST_DATABASE_URL`/`TEST_DIRECT_URL`, многослойный guard, отсутствие fallback на рабочие URL | Тесты шли в рабочую БД |
| 9 | §3.3/создание игры: стартовое распределение не параметризовано | **D2 (утверждено, вариант C):** начальное распределение параметризованное (`reserveOpeningAmount`, `storeOpeningAmount`, целые копейки `>= 0`, сумма = `initialBalance`). Параметры передаются при создании игры (опционально); обратная совместимость — старые клиенты без полей работают с документированным default. UI настройки в P1.1 нет. Конкретные defaults — OQ-09a (не назначены). | Нужно безопасно поддержать разные стартовые стратегии без угадывания |
| 10 | §3.3.2: политика исторических expense/withdrawal не зафиксирована | **D3 (утверждено):** `STRICT_V1`. Исторические `OWNER_WITHDRAWAL`/`OPERATING_EXPENSE` без однозначного доказательства источника = `AMBIGUOUS`; авто-backfill запрещён; угадывание по `storeId`/типу запрещено; авто-исправление отрицательного RESERVE запрещено. `POLICY_V2/V3` не выбраны. | Исключить скрытые допущения при backfill |
| 11 | §9: контракты cash-accounts/transfers не детализированы | **D4 (утверждено, A+):** зафиксированы формы `GET /api/cash-accounts`, `GET/POST /api/transfers`, `TransferDTO` (только подтверждённые поля модели), idempotency POST (`idempotent` true/false), error envelope P0, деньги строками копеек, отсутствие частичных изменений. | Убрать неоднозначность API перед реализацией |

Терминология (A.2): `source` — **провенанс** операции (`MANUAL`/`SIMULATION`/`AUTOMATION`/`SYSTEM`); `fundingAccountType` — **счёт списания** (`RESERVE`/`STORE`). Эти понятия не смешиваются. Имя `cashSource` не используется.

Детализация — `docs/P1.1-IMPLEMENTATION-PLAN.md` §3.4, §3.6–§3.8, §3.10–§3.12, §7.7.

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
| Backfill legacy-игры **(A.2)** | 1 транзакция Serializable на игру; первым шагом блокировка `Game` |
| Provisioning новой игры **(A.2)** | 1 транзакция: Game + Store + OPENING_BALANCE + счета + начальные entries + `allocationState = PROVISIONED` |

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
| amount | BigInt `>= 0` (`> 0` для всех типов, кроме `BACKFILL`) **(A.2)** |
| balanceBefore | BigInt |
| balanceAfter | BigInt |
| gameDay | Int? |
| source | `MANUAL` / `SIMULATION` / `AUTOMATION` / `SYSTEM` — **провенанс** операции, не счёт списания **(A.2)** |
| idempotencyKey | unique, **NOT NULL** (детерминированный системный или клиентский ключ) **(A.2)** |
| metadata | Json? |
| createdAt | DateTime |

Правило: записи только создаются. UPDATE/DELETE запрещены бизнес-логикой. Любая корректировка — новой compensating entry (в P1 не планируется, кроме явного admin repair процесса вне runtime).

Ограничения на `amount` **(A.2)**:
- обычные записи (`EXTERNAL_*`, `TRANSFER_*`, `FUNDING_*`) — `amount > 0`;
- `BACKFILL` — `amount >= 0` (snapshot счёта с нулевым балансом должен существовать);
- отрицательный `amount` запрещён всегда.

Счёт списания не является полем БД: он определяется связью `cashAccountId`. Входной параметр API/сервисов — `fundingAccountType: "RESERVE" | "STORE"` **(A.2)**.

Состояние регистра **(A.2, D1 утверждено)**: денежные операции выполняются только при `Game.allocationState ∈ {BACKFILLED, PROVISIONED}`; при `NOT_INITIALIZED` — `ALLOCATION_NOT_INITIALIZED`. `Game.allocationState` — enum-поле (`NOT_INITIALIZED` default), fail-closed guard; не заменяется наличием `CashAccount` и не выводится из `GameEvent`.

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
| idempotencyKey | unique, **NOT NULL** **(A.2)** |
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

**(A.2, D1/D2)** Snapshot-backfill применяется **только** к существующим (legacy) играм. Новая игра инициализируется иначе — provisioning в транзакции создания: счета создаются, начальный капитал проводится обычной `EXTERNAL_IN`-записью (`OPENING_BALANCE`) по параметризованному распределению (`reserveOpeningAmount + storeOpeningAmount == initialBalance`; defaults — OQ-09a), `BACKFILL`-записей у неё нет, `allocationState = PROVISIONED`. Backfill на такой игре отклоняется (`BACKFILL_NOT_APPLICABLE`).

#### 3.3.2. Расчёт начальных остатков RESERVE и STORE **(A.2 — переработано)**

Вход: текущее `Game.balance` (реальный, канонический), список stores игры, исторические Operations и их связи (`Sale`/`Purchase`).

1. `companyBalance = Game.balance` (не менять).
2. **Классифицировать каждую денежную `Operation` по отдельности** — по типу, фактическому экономическому назначению, доступным связям и другим достоверным признакам. Наличие/отсутствие `storeId` само по себе **не является** основанием для отнесения к счёту:
   - `storeId` может быть утрачен (`Operation.storeId`, `Expense.storeId`, `OwnerWithdrawal.storeId` — `onDelete: SetNull`);
   - `Purchase.storeId`/`Sale.storeId` — `not null` + `Cascade`, поэтому исчезновение документа вместе с магазином недоказуемо постфактум;
   - `Store` не хранит признак удаления, поэтому «магазин удалён» и «операция уровня компании» неразличимы.
3. Допустимые доказательства в P0:
   - **E1** — тип операции, который в P0 требовал магазин, + живой `storeId` этой игры + связанный документ с тем же `storeId` (`SALE`/`PURCHASE`/`AUTOMATION_PURCHASE`) → `STORE`;
   - **E2** — `OPENING_BALANCE` с живым `storeId` → `STORE`;
   - **E3/E4/E5** — машинно-читаемый признак счёта в `metadata`, утверждённая политика реконструкции для типа, ручная разметка. В P0 таких признаков нет; политика по умолчанию `STRICT_V1` их не применяет.
4. Если источник **невозможно достоверно определить** (исторические `OPERATING_EXPENSE`, `OWNER_WITHDRAWAL`, `OPENING_BALANCE` без магазина при наличии магазинов, `SALE`/`PURCHASE` с утраченным `storeId`, неизвестный тип) — операция получает `AMBIGUOUS`. Она **не попадает ни в STORE, ни в RESERVE** ни при каких условиях.
5. Любая `AMBIGUOUS` денежная операция **останавливает backfill**: snapshot не создаётся, формируется диагностический отчёт. Автоматический перенос спорных сумм в `RESERVE` запрещён.
6. Контрольная сумма: `reserveNet + sum(storeNet) + ambiguousSignedNet == companyBalance`, где `ambiguousSignedNet` — сумма, не отнесённая ни к одному счёту. Расхождение → `BACKFILL_RECONCILIATION_MISMATCH`.
7. Знак операции берётся из типа (`Operation.amount` — положительная величина): `+` для `SALE`/`OPENING_BALANCE`; `−` для `PURCHASE`/`AUTOMATION_PURCHASE`/`OPERATING_EXPENSE`/`OWNER_WITHDRAWAL`; `0` для `INITIAL_STOCK`/`UNMET_DEMAND`/`SYSTEM`/`TRANSFER_*`.
8. Неденежные типы исключаются и ни в одном счёте не участвуют.
9. Нормализация исторического дефицита STORE (см. 3.3.3), затем итог: `reserveBalance` и `storeBalance[]`.

Единственное разрешённое упрощение — `RESERVE_ONLY_GAME`: если в игре нет ни одного живого магазина и нет признаков утраченной атрибуции, все суммы физически могут быть только в `RESERVE`. Классификация помечается как derived-правило и попадает в отчёт отдельным списком.

Честное следствие: в игре с историческими расходами или изъятиями backfill в `STRICT_V1` **не выполнится** — он остановится и сформирует отчёт. Это принятое ограничение: суммы не перекладываются в резерв «чтобы сошлось».

#### 3.3.3. Исторический дефицит STORE и финансирование из RESERVE

Если `storeNet_i < 0` для магазина (исторически расходы/закупки превышали allocation без явной модели), это означает неявное финансирование из общего кэша.

Нормализация (детерминированная, только в расчёте backfill):
- `deficit_i = max(0, -storeNet_i)`
- `storeBalance_i = max(0, storeNet_i)`
- `totalDeficit = sum(deficit_i)`
- `reserveBalanceRaw = reserveNet`
- `reserveBalanceNormalized = reserveNet - totalDeficit`
- `reserveShortfall = max(0, -reserveBalanceNormalized)`

**(A.2)** В отчёте эти показатели разделены и не подменяют друг друга: `reserveNetRaw`, `totalStoreDeficit`, `reserveBalanceNormalized`, `reserveShortfall`, `ambiguousSignedNet`. «Отрицательный резерв» — это только `reserveShortfall > 0` после нормализации.

Проверки:
- Если `reserveShortfall > 0` — backfill **не выполняется** (`BACKFILL_NEGATIVE_RESERVE`), требуется ручной разбор данных. Автокоррекция балансов, искусственные проводки и «списание дефицита» запрещены; `Game.balance` не меняется.
- Итоговая сумма сохраняется: `reserveBalanceNormalized + sum(storeBalance_i) == reserveNet + sum(storeNet_i) == companyBalance` (при отсутствии `AMBIGUOUS`).

В metadata snapshot-entry STORE записывается `storeNetRaw`, `fundingFromReserve=deficit_i`, `calculatedBalance=storeBalance_i`; в RESERVE — `reserveNetRaw`, `totalFundingToStores=totalDeficit`. Это объясняет нормализацию без создания второго набора движений.

Для счёта с нулевым балансом snapshot-запись всё равно создаётся (`amount = 0`): иначе нельзя отличить «счёт инициализирован с нулём» от «счёт отсутствует» **(A.2)**.

#### 3.3.4. Атомарность и конкурентность backfill для одной игры **(A.2)**

Backfill выполняется как **одна интерактивная DB-транзакция** (Serializable) на игру:

1. **Первым шагом** — блокировка строки `Game` (`SELECT ... FOR UPDATE`). Тот же порядок блокировок используют все денежные операции (`Game` → `RESERVE` → `STORE`), поэтому backfill и денежная операция не могут видеть разные версии `Game.balance`.
2. Проверить precondition: `Game.allocationState = NOT_INITIALIZED`, нет audit marker и snapshot entries. `BACKFILLED` → no-op, `PROVISIONED` → `BACKFILL_NOT_APPLICABLE`.
3. **После** получения блокировки прочитать `Game.balance`, stores, связи `Sale`/`Purchase` и все Operations игры.
4. Классифицировать каждую операцию (3.3.2). Есть `AMBIGUOUS` или нарушение целостности → abort + отчёт.
5. Рассчитать остатки и пройти reconciliation checks (3.3.6).
6. Создать/получить `CashAccount` RESERVE и STORE для каждой store.
7. Вставить **ровно 1 snapshot entry на account** (включая нулевые) с детерминированным idempotency key.
8. Установить `CashAccount.balance = snapshot.balanceAfter` (кэш).
9. Записать audit marker (`GameEvent`) `P1_ALLOCATION_BACKFILL_APPLIED` и `allocationState = BACKFILLED`.

При любой ошибке транзакция откатывается целиком — частично применённого состояния не остаётся. При `P2034` допускается не более 3 повторов, затем `BACKFILL_SERIALIZATION_CONFLICT` без записи.

#### 3.3.5. Повторный запуск backfill (успешный / частично завершённый)

- **После успешного выполнения:** повторный запуск видит `allocationState = BACKFILLED` и возвращает существующий результат (no-op). Новые entries не создаются, snapshot не пересчитывается.
- **На новой (`PROVISIONED`) игре:** backfill **не применим** (`BACKFILL_NOT_APPLICABLE`): регистр уже создан при создании игры, snapshot истории не существует **(A.2)**.
- **После частично завершённого выполнения:** частичного состояния быть не должно, так как backfill атомарен (транзакция). Если транзакция оборвалась — откат, `allocationState` остаётся `NOT_INITIALIZED`.
- **Защита от гонки:** блокировка `Game` первой + `allocationState`-precondition + уникальность `CashAllocationEntry.idempotencyKey` + уникальность `CashAccount(gameId, accountType, storeId)` + Serializable transaction.
- **Если данные игры изменились после успешного backfill:** повторный backfill **не пересчитывает** и не перезаписывает snapshot. Allocation дальше ведётся обычными P1 движениями. Ручной repair — только отдельной админ-процедурой вне P1 runtime.

#### 3.3.6. Проверка равенства суммы allocation-счетов Game.balance

Проверки выполняются до commit и после read-verification:

- `companyBalance == Game.balance` (значение не изменилось).
- `reserveBalanceNormalized + sum(storeBalance_i) == companyBalance`.
- Для каждой snapshot entry: `balanceBefore == 0`, `balanceAfter == calculatedBalance` (включая нулевые).
- `SUM(balanceAfter) по snapshot entries игры == companyBalance`.
- После записи: `SUM(CashAccount.balance) WHERE gameId=? == Game.balance`.
- Journal==cache: для каждого account `balance == last(balanceAfter)`; для счёта с **пустым** журналом допускается `balance == 0` (актуально для `PROVISIONED`-игр, где RESERVE может быть нулевым) **(A.2)**.
- `allocationState` изменился на `BACKFILLED` ровно в этой транзакции; audit marker присутствует ровно один **(A.2)**.

Если любая проверка не проходит — ошибка, транзакция не коммитится.


### 3.4. Правила изменения аналитических счетов **(A.2 — для новых операций)**

`storeId` — **контекст** операции. Счёт списания задаётся отдельно (`fundingAccountType`). Эти поля не подменяют друг друга.

| Операция | Game.balance (реальный) | Allocation register | Примечание |
|---|---:|---|---|
| Продажа (SALE) | `+revenue` | `STORE(store) +revenue` | EXTERNAL_IN; `storeId` обязателен, источник не настраивается |
| Закупка (PURCHASE / AUTOMATION_PURCHASE) | `-cost` | `STORE(store) -cost` | EXTERNAL_OUT; при нехватке allocation — funding rule (§3.5) |
| Операционный расход, `fundingAccountType = STORE` | `-amount` | `STORE(store) -amount` | EXTERNAL_OUT; `storeId` обязателен; только при явном выборе пользователя |
| Операционный расход, без параметра или `RESERVE` (`default`) | `-amount` | `RESERVE -amount` | EXTERNAL_OUT; `storeId` (если передан) — только контекст |
| Личное изъятие (OWNER_WITHDRAWAL), без параметра или `RESERVE` (`default`) | `-amount` | `RESERVE -amount` | EXTERNAL_OUT; наличие `storeId` **не** означает списание из STORE |
| Личное изъятие, `fundingAccountType = STORE` | `-amount` | `STORE(store) -amount` | EXTERNAL_OUT; только при явном выборе |
| Расширение/открытие филиала (EXPANSION_EXPENSE) | `-amount` | `RESERVE -amount` | ⏭ тип вводится вместе с progression (вне P1.1, §8.1) |
| Внутренний перевод (CashTransfer) | `0` | source `-amount`, target `+amount` | TRANSFER_OUT/IN; счета указываются явно |
| Auto-funding магазина | `0` | `RESERVE -amount`, `STORE +amount` | FUNDING_OUT/IN, SYSTEM_FUNDING; только где разрешено (§3.5) |

Общие правила:
- Внешняя операция = Operation + allocation entry/entries + обновление Game.balance + обновление CashAccount кэша — атомарно.
- Transfer/funding = CashTransfer + 2 entries + обновление 2 CashAccount кэшей — атомарно, Game.balance не трогать.
- Нельзя создавать Operation без соответствующей allocation записи (кроме не-денежных типов, где amount movement = 0).
- **`PURCHASE`/`SALE` не принимают произвольный источник**: попытка задать иной `fundingAccountType` — `FUNDING_ACCOUNT_NOT_ALLOWED`.
- **`fundingAccountType = STORE` требует `storeId`**, иначе `STORE_ID_REQUIRED`.
- Новая семантика применяется **только к новым операциям**. Исторические записи классифицируются по §3.3.2 и не переинтерпретируются этими правилами. Причина изменения — §A.2 п.3.

### 3.5. Финансирование магазина при недостаточности allocation **(A.2 — область применения сужена)**

Сценарий: store allocation меньше суммы денежной операции магазина, но в RESERVE есть деньги.

| Операция | Auto-funding | Комментарий |
|---|---|---|
| `PURCHASE`, `AUTOMATION_PURCHASE` | ✅ разрешён | Закупка — операция магазина по своей экономике |
| `OPERATING_EXPENSE` (`fundingAccountType = STORE`) | ❌ запрещён в P1.1 | Недостаток → `INSUFFICIENT_ALLOCATION`; резерв не подтягивается |
| `OWNER_WITHDRAWAL` | ❌ запрещён всегда | Личное изъятие не должно финансироваться из резерва |
| `SALE` | — | Входящий поток, funding не нужен |
| Внутренний перевод | — | Отдельная операция (`CashTransfer`), не auto-funding |

Алгоритм (внутри той же DB-транзакции):
1. Прочитать/заблокировать `Game` → STORE и RESERVE accounts (фиксированный порядок).
2. `required = amount - store.balance` (если `store.balance < amount`, иначе 0).
3. Если `required == 0` — funding не нужен.
4. Если `required > 0`, операция входит в разрешённый список и `reserve.balance >= required`:
   - создать `CashTransfer(SYSTEM_FUNDING, RESERVE->STORE, required, operationId/context, idempotencyKey=alloc-funding-transfer:${operationId})`;
   - создать 2 entries: `FUNDING_OUT` на RESERVE и `FUNDING_IN` на STORE;
   - обновить кэши RESERVE/STORE;
   - продолжить основную операцию (списание с STORE).
5. Если `required > 0` и условие не выполнено — отклонить основную операцию с `INSUFFICIENT_ALLOCATION` (details: `fundingAccountType`, `storeBalance`, `reserveBalance`, `required`, `autoFundingEnabled`, `allowed`). Никаких частичных изменений.

Примечания:
- Auto-funding не меняет `Game.balance`; сумма счетов не меняется.
- Ручной transfer RESERVE->STORE доступен всегда (если средств достаточно).
- Auto-funding логируется как обычный transfer и виден в истории.
- Внутренний перевод оформляется **отдельной операцией**, а не скрытым изменением баланса.

### 3.6. Reconciliation

Обязательные проверки:
1. **Company cash:** `Game.balance == opening + sum(external_in) - sum(external_out)` по Operation ledger. `TRANSFER_IN/OUT` в формулу не входят.
2. **Allocation total:** `reserve.balance + sum(store balances) == Game.balance` (только для инициализированной игры).
3. **Journal == cache:** для каждого account `balance == last(balanceAfter)` и `== sum(IN)-sum(OUT)`; для счёта с **пустым** журналом допускается `balance == 0` **(A.2)**.
4. **Transfer neutrality:** для каждого transfer `OUT.amount == IN.amount`; суммарный net effect transfer/funding на `Game.balance` = 0.
5. **No missing entries:** каждая денежная Operation имеет соответствующую allocation entry(ies); каждый transfer имеет 2 entries. Проверка применяется к операциям **после границы инициализации** для `BACKFILLED`-игр и ко всем операциям для `PROVISIONED`-игр **(A.2)**.

Состояние инициализации учитывается явно **(A.2)**:

| `Game.allocationState` | Поведение reconciliation |
|---|---|
| `NOT_INITIALIZED` | проверки 2–5 не выполняются; статус `NOT_INITIALIZED` («требуется инициализация регистра»), ничего не «чинится» |
| `BACKFILLED` | проверки 1–5 с границей backfill |
| `PROVISIONED` | проверки 1–5 без исторического исключения |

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

**(A.2)** В P1.1 шаг 1 **не реализуется**: модели `SimulationRun` ещё нет, а фиктивная проверка запрещена. Она появляется в P1.2 в том же сервисе. `gameId` передаётся явно (эвристический выбор игры недопустим).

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
- `Game`: `currentDay Int @default(0)`; `allocationState` (`NOT_INITIALIZED`/`BACKFILLED`/`PROVISIONED`, default `NOT_INITIALIZED`) **(A.2, D1 утверждено)**.
- `Operation`: `gameDay Int?`, `simulationRunId?`, `simulationDayId?`, `source?` (провенанс, `MANUAL`/`SIMULATION`/`AUTOMATION`/`SYSTEM`), `cashTransferId?`.
- `CustomerVisit`: `gameDay?`, `simulationRunId?`, `simulationDayId?`, `visitIndex?`.
- `Store`: `isPrimary Boolean @default(false)`, `openedAt?`, `openingCost BigInt @default(0)` — **⏭ не входят в обязательную схему P1.1** (progression, правила которого не утверждены) **(A.2)**.
- `AutomationRule/Log`, `AdaptationParameter/Log`: поля для day/window/reason/mode/target/cooldown (additive).
- `OperationType`: `TRANSFER_IN`, `TRANSFER_OUT`. `EXPANSION_EXPENSE` — **⏭ вводится вместе с progression, не в P1.1** **(A.2)**.

### 8.2. Новые модели
- `StoreProductPrice` (P1.1).
- `CashAccount`, `CashAllocationEntry` (обязательный журнал), `CashTransfer`.
- `SimulationRun`, `SimulationDay`, опционально `SimulationStepLog` (P1.2).

### 8.3. Индексы/уникальности
- `CashAllocationEntry.idempotencyKey` unique **NOT NULL**, детерминированный **(A.2)**.
- `CashTransfer.idempotencyKey` unique **NOT NULL** **(A.2)**.
- `CashAccount` unique `(gameId, accountType, storeId)`.
- `StoreProductPrice` unique `(storeId, productId)`.
- `SimulationDay` unique `(simulationRunId, dayIndex)` и `(simulationRunId, gameDay)`.
- Индексы по `gameDay`, `simulationRunId`, `storeId`, `createdAt`.

---

## 9. API (проект, additive)

Существующие endpoints сохраняются.

**Обязательный `gameId` (A.2).** `gameId` обязателен для всех денежных и новых операций: `POST /api/expenses`, `POST /api/withdrawals`, `POST /api/transfers`, `GET /api/cash-accounts`, `POST /api/game/advance-day`, а также существующих `GET /api/finance`, `GET /api/operations`, `POST /api/game/reset`. Сервер **никогда** не выбирает игру эвристикой («последняя игра»). `GET /api/game` остаётся read-only discovery и не используется для атрибуции денег.

**Источник средств (A.2).** `POST /api/expenses` и `POST /api/withdrawals` принимают `fundingAccountType: "RESERVE" | "STORE"` (default `RESERVE`). `storeId` — контекст, не источник. `POST /api/purchases` и `POST /api/sales` источник не принимают (всегда `STORE(storeId)`).

- Прогрессия: `GET /api/progression`, `POST /api/progression/upgrade` — **⏭ вне P1.1 (A.2)**.
- Магазины/цены: `POST /api/stores`, `GET /api/stores/:id/summary` — ⏭ вне P1.1; `GET/PUT /api/stores/:storeId/prices/:productId` — в P1.1.
- Allocation/переводы: `GET /api/cash-accounts?gameId=`, `POST /api/transfers`, `GET /api/transfers?gameId=&limit=&cursor=`. **D4 (утверждено):** ответы и idempotency фиксируются в плане §3.12.3 (TransferDTO, `idempotent` true/false, no partial effects, P0 error envelope, money strings).
- Симуляция: `POST /api/simulations`, `GET /api/simulations/:id`, `GET /api/simulations/:id/days`, `POST /api/simulations/:id/resume`, `POST /api/simulations/:id/cancel` — P1.2.
- День: `POST /api/game/advance-day`.
- Автозаказ: CRUD rules + `POST /api/automation/run` + logs — P1.3.
- Адаптация: params/recalculate/reset/logs — P1.4.
- Отчёты: расширение `/api/finance` + `/api/reports/daily` + `/api/reports/network` — P1.2+.

Ошибки P1: `STAGE_LOCKED`, `PROGRESSION_CONDITIONS_NOT_MET`, `INSUFFICIENT_FUNDS`, `INSUFFICIENT_ALLOCATION`, `INSUFFICIENT_STOCK`, `TRANSFER_SAME_ACCOUNT`, `TRANSFER_INVALID_AMOUNT`, `SIMULATION_INVALID_CONFIG`, `SIMULATION_ALREADY_RUNNING`, `DAY_ADVANCE_CONFLICT`, `AUTOMATION_RULE_CONFLICT`, `ADAPTATION_NOT_AVAILABLE`, `RECONCILIATION_MISMATCH`.

Ошибки уровня allocation/инициализации **(A.2)**: `GAME_ID_REQUIRED` (400), `GAME_NOT_FOUND` (404), `STORE_ID_REQUIRED` (400), `STORE_NOT_FOUND` (404), `FUNDING_ACCOUNT_NOT_ALLOWED` (400), `ALLOCATION_NOT_INITIALIZED` (409), `ALLOCATION_STATE_INCONSISTENT` (500), `IDEMPOTENCY_KEY_REUSED` (409), `SERIALIZATION_CONFLICT` (409), `BACKFILL_ALREADY_APPLIED` (no-op), `BACKFILL_NOT_APPLICABLE` (409), `BACKFILL_AMBIGUOUS_OPERATIONS`, `BACKFILL_RECONCILIATION_MISMATCH`, `BACKFILL_NEGATIVE_RESERVE`, `BACKFILL_INTEGRITY_VIOLATION`, `BACKFILL_SERIALIZATION_CONFLICT`.

---

## 10. UI (игровой, не ERP)

- **Магазин**: текущий экран + выбор магазина + `День N` + эффективная цена магазина.
- **Сеть**: резерв, доступно магазину, перевод средств (подпись «не меняет общий баланс»). Блок этапа/условий/филиалов — **⏭ вместе с progression (A.2)**.
- **Симуляция**: параметры, запуск, прогресс, дни, итог, resume/cancel.
- **Автозаказ**: правила, журнал причин.
- **Адаптация**: коэффициенты, история, пересчёт/сброс.
- **Финансы**: компания/магазин, cash, reserve, allocation, P&L, reconciliation; при `NOT_INITIALIZED` — объяснение вместо пустых цифр.
- **История**: операции + фильтры по gameDay/source/run; `TRANSFER_*` отображаются как перевод.
- **Расход/изъятие**: явный выбор «Источник средств: Резерв | Магазин» (default — Резерв) **(A.2)**.

Подписи в UI: «перевод средств» (не меняет общий баланс), «цена действует на будущие продажи», «источник средств не меняет прибыль — только аналитический счёт», «адаптация влияет только на будущий спрос».

---

## 11. План реализации (после утверждения)

| Этап | Состав | Зависимости | Сложность |
|---|---|---|---:|
| P1.0 | Финал контракта, тест-план, shared types sync | — | S |
| P1.1 | currentDay, `allocationState`, StoreProductPrice, CashAccount/Entry/Transfer, backfill существующих игр + provisioning новых, API/UI сети и цен. **Progression/branch — вне P1.1** **(A.2)** | P1.0 | L |
| P1.2 | SimulationRun/Day/(StepLog), demand, day runner, resume/cancel, reports, UI | P1.0,P1.1 | L |
| P1.3 | Автозаказ rules/runner/logs/hooks/UI | P1.1,P1.2 | M |
| P1.4 | Адаптация params/recalc/reset/logs/UI | P1.2 | M |
| P1.5 | Консолидация, E2E, docs/AI-history | P1.1–P1.4 | M |

Критический путь: `P1.0 -> P1.1 -> P1.2 -> P1.4 -> P1.5` (P1.3 параллельно после P1.2).

Progression/branch вынесен из P1.1 в отдельный этап: для него нет утверждённых правил (условия перехода `KIOSK → STORE → CHAIN`, стоимость открытия, параметры нового магазина). P1.1 не добавляет `Store.isPrimary/openedAt/openingCost` и `OperationType.EXPANSION_EXPENSE` **(A.2)**.

---

## 12. Критерии приёмки (ключевые)

### 12.1. Allocation/Transfer
- **INIT-01**: backfill не меняет `Game.balance`; выбран snapshot-алгоритм (1 snapshot entry на account, без replay истории); `reserve + sum(stores) == Game.balance`; повтор после успеха = no-op; частичное состояние исключено атомарной транзакцией.
- **INIT-02 (A.2, D2)**: новая игра создаётся сразу с `allocationState = PROVISIONED`; начальное распределение параметризованное (`reserveOpeningAmount + storeOpeningAmount == initialBalance`, defaults = OQ-09a); её денежные операции не требуют и не ожидают backfill; `BACKFILL`-записей у неё нет; backfill на ней отклоняется `BACKFILL_NOT_APPLICABLE`.
- **ALLOC-STATE-01 (A.2)**: `NOT_INITIALIZED` → денежная операция отклоняется `ALLOCATION_NOT_INITIALIZED`, без создания счетов/entries; `BACKFILLED` и `PROVISIONED` проходят.
- **CLASS-01 (A.2, D3)**: исторические операции классифицируются по типу/назначению/связям; `storeId` сам по себе не даёт ни `STORE`, ни `RESERVE`; недоказуемая операция → `AMBIGUOUS` и backfill **не выполняется** (snapshot не создаётся). Для исторических OWNER_WITHDRAWAL/OPERATING_EXPENSE действует `STRICT_V1` (AMBIGUOUS без доказательства источника).
- **SNAP-01 (A.2)**: ровно одна snapshot-entry на каждый счёт legacy-игры, включая счета с нулевым балансом (`amount = 0`); обычная entry с `amount = 0` отклоняется сервисом и БД.
- **BACKFILL-CONC-01 (A.2)**: backfill и денежная операция сериализуются блокировкой `Game`; snapshot не строится по устаревшему `Game.balance`; при `P2034` — ограниченный retry, затем отказ без записи.
- **GAME-ID-01 (A.2)**: денежная операция без `gameId` → `GAME_ID_REQUIRED`; при нескольких играх операция попадает строго в указанную; эвристический выбор игры отсутствует.
- **TEST-ENV-01 (A.2)**: тесты и миграции выполняются только на отдельной test-БД; guard отвергает production/dev/shared-таргеты, пустой allowlist и несовпадение URL до первого подключения.
- **TR-01**: transfer STORE_A->STORE_B уменьшает A и увеличивает B на сумму; `Game.balance` неизменен; 2 entries + transfer созданы.
- **TR-02**: недостаточный allocation без auto-funding -> `INSUFFICIENT_ALLOCATION`, без частичных изменений.
- **FUND-01**: покупка при недостаточном STORE allocation и достаточном RESERVE (autoFunding=true) -> создаётся funding transfer+entries, затем покупка; `Game.balance` уменьшается только на стоимость покупки.
- **FUND-02 (A.2)**: auto-funding не применяется к `OWNER_WITHDRAWAL` и к `OPERATING_EXPENSE` на этапе P1.1; недостаток → `INSUFFICIENT_ALLOCATION` без подтягивания резерва.
- **REC-01**: после любой последовательности выполняются reconciliation проверки 1–5 (с учётом `allocationState`).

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
- Progression/ветки магазинов (`KIOSK → STORE → CHAIN`, `Store.isPrimary/openedAt/openingCost`, `EXPANSION_EXPENSE`) — нет утверждённых правил, отдельный этап **(A.2)**.
- Мягкое удаление магазина (`Store.deletedAt`) — меняет модель `Store`, отдельный этап **(A.2)**.

---

## 14. Итог
P1.0 фиксирует модель: единый реальный `Game.balance`, аналитический allocation register (reserve/store) с обязательным append-only журналом, StoreProductPrice с snapshot цены, `Game.currentDay` и безопасное возобновление симуляции. Реализация может начинаться только после вашего явного утверждения этого документа.

Поправки §A.2 (Rev 3) и решения D1–D4 (Rev 4) уточняют: классификация исторических операций по доказательствам вместо `storeId`; `Game.allocationState` (D1, утверждено) и два режима инициализации (`BACKFILLED`/`PROVISIONED`); параметризованное стартовое распределение (D2, defaults=OQ-09a); `STRICT_V1` (D3); контракты cash-accounts/transfers (D4); `storeId` как контекст и `fundingAccountType` как счёт; сужение auto-funding; обязательный `gameId`; изоляция тестовой БД; вынос progression и `EXPANSION_EXPENSE` из обязательной схемы P1.1.