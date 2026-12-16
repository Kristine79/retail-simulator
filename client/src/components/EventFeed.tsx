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
  if (v.status === "WAITING") {
    return {
      id: `visit-${v.id}`,
      icon: "🙋",
      tone: "stock",
      title: `${v.customer?.name ?? "Покупатель"} подошёл к прилавку`,
      detail: `Хочет ${product} ×${v.requestedQty}`,
      createdAt: v.createdAt,
    };
  }
  if (v.status === "SERVED") {
    return {
      id: `visit-${v.id}`,
      icon: "🛒",
      tone: "sale",
      title: `${v.customer?.name ?? "Покупатель"} купил ${product} ×${v.servedQty || v.requestedQty}`,
      detail: "Продажа проведена, деньги поступили в кассу",
      createdAt: v.createdAt,
    };
  }
  if (v.status === "PARTIALLY_SERVED") {
    return {
      id: `visit-${v.id}`,
      icon: "⚠️",
      tone: "unmet",
      title: `${v.customer?.name ?? "Покупатель"} купил ${product} частично`,
      detail: `Продано ${v.servedQty} шт., не хватило ${v.unmetQty} шт. — упущенный спрос`,
      createdAt: v.createdAt,
    };
  }
  return {
    id: `visit-${v.id}`,
    icon: "🚶",
    tone: "unmet",
    title: `${v.customer?.name ?? "Покупатель"} ушёл без покупки`,
    detail: `${product} закончился — зафиксирован упущенный спрос (${v.requestedQty} шт.)`,
    createdAt: v.createdAt,
  };
}

export function EventFeed({ visits, operations, automationLogs }: EventFeedProps) {
  const items: FeedItem[] = [];

  for (const v of visits) items.push(visitEvent(v));

  for (const log of automationLogs) {
    const product = log.rule?.product?.name ?? "Товар";
    items.push({
      id: `auto-${log.id}`,
      icon: log.status === "SUCCESS" ? "🤖" : "🚫",
      tone: "auto",
      title: `Автозаказ: ${product} — ${log.status === "SUCCESS" ? "заказ создан" : log.status === "FAILED" ? "отказ" : "пропущено"}`,
      detail: log.message,
      createdAt: log.createdAt,
    });
  }

  for (const op of operations) {
    if (!["PURCHASE", "AUTOMATION_PURCHASE", "OPERATING_EXPENSE", "OWNER_WITHDRAWAL"].includes(op.type)) continue;
    items.push({
      id: `op-${op.id}`,
      icon:
        op.type === "PURCHASE"
          ? "📦"
          : op.type === "AUTOMATION_PURCHASE"
            ? "🤖"
            : op.type === "OPERATING_EXPENSE"
              ? "🧾"
              : "💸",
      tone: op.type === "PURCHASE" || op.type === "AUTOMATION_PURCHASE" ? "stock" : "money",
      title: opTypeLabels[op.type] ?? op.type,
      detail: `${op.description} • ${formatMoney(op.amount)}`,
      createdAt: op.createdAt,
    });
  }

  const feed = items
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .slice(0, 10);

  return (
    <section className="event-feed" aria-label="Лента событий">
      <div className="event-feed__head">
        <div className="event-feed__title">
          <span className="event-feed__live" aria-hidden="true" />
          Лента событий
        </div>
        <span className="event-feed__sub">Покупатели, поставки и автоматизация</span>
      </div>
      {feed.length === 0 ? (
        <div className="event-feed__empty">
          Пока тихо. Позовите первого покупателя или запустите симуляцию дней.
        </div>
      ) : (
        <div className="feed-list">
          {feed.map((item) => (
            <div key={item.id} className={`feed-item feed-item--${item.tone}`}>
              <span className="feed-icon" aria-hidden="true">
                {item.icon}
              </span>
              <div className="feed-copy">
                <div className="feed-title">{item.title}</div>
                {item.detail && <div className="feed-detail">{item.detail}</div>}
              </div>
              <span className="feed-time">{timeLabel(item.createdAt)}</span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
