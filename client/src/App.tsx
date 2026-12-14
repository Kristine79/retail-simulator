export function App() {
  return (
    <div className="min-h-screen px-4 py-8 text-ink">
      <div className="mx-auto max-w-5xl">
        <header className="mb-6 rounded-2xl bg-white/80 p-6 shadow-panel backdrop-blur">
          <p className="text-sm font-semibold uppercase tracking-wide text-brand-700">Retail Simulator</p>
          <h1 className="mt-2 text-3xl font-extrabold">От ларька до торговой сети</h1>
          <p className="mt-2 max-w-2xl text-sm text-slate-600">
            P0.1: каркас проекта создан (client/server/shared, Prisma schema, Neon config).
            Следующий шаг — бизнес-логика, API и игровой экран магазина.
          </p>
        </header>

        <div className="grid gap-4 md:grid-cols-3">
          <div className="rounded-2xl bg-white p-5 shadow-panel">
            <div className="text-sm text-slate-500">Этап</div>
            <div className="mt-2 text-2xl font-bold">Ларёк</div>
            <div className="mt-3 text-sm text-slate-600">Стартовый этап игры</div>
          </div>
          <div className="rounded-2xl bg-white p-5 shadow-panel">
            <div className="text-sm text-slate-500">Баланс</div>
            <div className="mt-2 text-2xl font-bold">—</div>
            <div className="mt-3 text-sm text-slate-600">Подключится к API</div>
          </div>
          <div className="rounded-2xl bg-white p-5 shadow-panel">
            <div className="text-sm text-slate-500">Покупатели</div>
            <div className="mt-2 text-2xl font-bold">—</div>
            <div className="mt-3 text-sm text-slate-600">Игровая сцена в P0.4</div>
          </div>
        </div>

        <div className="mt-6 rounded-2xl border border-dashed border-brand-500/30 bg-brand-50/60 p-6">
          <h2 className="text-lg font-bold">Что уже подготовлено</h2>
          <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-slate-700">
            <li>Монорепо: <code>client/</code>, <code>server/</code>, <code>shared/</code>, <code>tests/</code>, <code>docs/ai-history/</code></li>
            <li>Prisma-схема под Neon PostgreSQL (BigInt копейки, операции, покупатели, расходы, адаптация, автоматизация)</li>
            <li>Seed начальной игры (ларёк, стартовый капитал, товары, начальные остатки, покупатели)</li>
            <li>Базовый Express API + заготовка под Vercel handler</li>
          </ul>
        </div>
      </div>
    </div>
  );
}
