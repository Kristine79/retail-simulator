import type { AutomationLog, CustomerVisit, Operation } from "../types/game";
import { formatMoney, opTypeLabels } from "../utils/format";

interface EventFeedProps {
  visits: CustomerVisit[];
  operations: Operation[];
  automationLogs: AutomationLog[];
}

interface FeedItem {
  id: string;
  icon: string;
  tone: "sale" | "unmet" | "stock" | "auto" | "money";
  title: string;
  detail?: string;
  createdAt: string;
}

function timeLabel(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" });
}

function visitEvent(v: CustomerVisit): FeedItem {
  const product = v.product?.name ?? "Товар";
  const name = v.customer?.name ?? "Покупатель";
  if (v.status === "WAITING") {
    return { id: `visit-${v.id}`, icon: "🧍", tone: "stock", title: `${name} у прилавка`, detail: `Хочет: ${product} ×${v.requestedQty}`, createdAt: v.createdAt };
  }
  if (v.status === "SERVED") {
    return { id: `visit-${v.id}`, icon: "✅", tone: "sale", title: `${name} купил(а) ${product} ×${v.servedQty || v.requestedQty}`, detail: "Продажа завершена", createdAt: v.createdAt };
  }
  if (v.status === "PARTIALLY_SERVED") {
    return { id: `visit-${v.id}`, icon: "⚠️", tone: "unmet", title: `${name}: частичная покупка`, detail: `${product}: продано ${v.servedQty}, не хватило ${v.unmetQty} шт.`, createdAt: v.createdAt };
  }
  return { id: `visit-${v.id}`, icon: "❌", tone: "unmet", title: `${name}: товар закончился`, detail: `${product}, запрос ${v.requestedQty} шт.`, createdAt: v.createdAt };
}

export function EventFeed({ visits, operations, automationLogs }: EventFeedProps) {
  const items: FeedItem[] = [];
  for (const v of visits) items.push(visitEvent(v));

  for (const log of automationLogs) {
    const product = log.rule?.product?.name ?? "Товар";
    items.push({
      id: `auto-${log.id}`,
      icon: log.status === "SUCCESS" ? "🤖" : "⚙️",
      tone: "auto",
      title: `Автозаказ: ${product}`,
      detail: log.message,
      createdAt: log.createdAt,
    });
  }

  for (const op of operations) {
    if (!["PURCHASE", "AUTOMATION_PURCHASE", "OPERATING_EXPENSE", "OWNER_WITHDRAWAL"].includes(op.type)) continue;
    items.push({
      id: `op-${op.id}`,
      icon: op.type === "PURCHASE" ? "📦" : op.type === "AUTOMATION_PURCHASE" ? "🤖" : op.type === "OPERATING_EXPENSE" ? "💸" : "🏦",
      tone: op.type === "PURCHASE" || op.type === "AUTOMATION_PURCHASE" ? "stock" : "money",
      title: opTypeLabels[op.type] ?? op.type,
      detail: `${op.description} · ${formatMoney(op.amount)}`,
      createdAt: op.createdAt,
    });
  }

  const feed = items
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .slice(0, 8);

  return (
    <section className="event-feed" aria-label="Лента событий">
      <div className="event-feed__head">
        <div>
          <div className="event-feed__title">Лента событий</div>
          <div className="event-feed__sub">Покупатели, поставки и автозаказ</div>
        </div>
        <span className="event-feed__count">{feed.length}</span>
      </div>
      {feed.length === 0 ? (
        <div className="event-feed__empty">Пока событий нет. Нажмите «Следующий покупатель» или начните день.</div>
      ) : (
        <div className="feed-list">
          {feed.map((item) => (
            <div key={item.id} className={`feed-item feed-item--${item.tone}`}>
              <span className="feed-icon" aria-hidden="true">{item.icon}</span>
              <div className="feed-copy">
                <div className="feed-title" title={item.title}>{item.title}</div>
                {item.detail && <div className="feed-detail" title={item.detail}>{item.detail}</div>}
              </div>
              <span className="feed-time">{timeLabel(item.createdAt)}</span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
