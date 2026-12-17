import { useEffect, useLayoutEffect, useState } from "react";

export type TourStepId = 1 | 2 | 3 | 4;

type StepDef = {
  id: TourStepId;
  title: string;
  text: string;
  selector: string;
  secondarySelector?: string;
  placement?: "top" | "bottom" | "left" | "right";
};

const STEPS: StepDef[] = [
  {
    id: 1,
    title: "Закупка товара",
    text: 'Полки нужно пополнять вовремя. Нажмите «Закупить», чтобы добавить товар на склад.',
    selector: '[data-tour="buy-first"]',
    placement: "left",
  },
  {
    id: 2,
    title: "Наценка",
    text: 'По умолчанию товар продаётся по себестоимости. Укажите цену выше закупочной и нажмите «ОК», чтобы зарабатывать.',
    selector: '[data-tour="price-first"]',
    placement: "left",
  },
  {
    id: 3,
    title: "Касса и покупатель",
    text: 'Пригласите покупателя и нажмите «Обслужить», чтобы совершить первую продажу.',
    selector: '[data-tour="cashier"]',
    placement: "top",
  },
  {
    id: 4,
    title: "Итог дня и рост",
    text: 'В конце каждого дня списывается аренда. Следите за чистой прибылью и переходите во вкладку «Развитие», чтобы вырасти из ларька в торговую сеть!',
    selector: '[data-tour="next-day"]',
    secondarySelector: '[data-tour="profit"]',
    placement: "bottom",
  },
];

type Rect = { top: number; left: number; width: number; height: number };

function unionRects(a: Rect, b: Rect): Rect {
  const top = Math.min(a.top, b.top);
  const left = Math.min(a.left, b.left);
  const right = Math.max(a.left + a.width, b.left + b.width);
  const bottom = Math.max(a.top + a.height, b.top + b.height);
  return { top, left, width: right - left, height: bottom - top };
}

function clamp(n: number, min: number, max: number) { return Math.max(min, Math.min(max, n)); }

function isVisible(el: HTMLElement): boolean {
  const style = window.getComputedStyle(el);
  if (style.display === "none" || style.visibility === "hidden") return false;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0;
}

function pickVisible(selector: string): HTMLElement | null {
  const nodes = Array.from(document.querySelectorAll(selector)) as HTMLElement[];
  return nodes.find(isVisible) ?? nodes[0] ?? null;
}

export function OnboardingTour({
  step,
  onSkip,
  onNext,
  onComplete,
}: {
  step: TourStepId;
  onSkip: () => void;
  onNext: () => void;
  onComplete: () => void;
}) {
  const def = STEPS.find((s) => s.id === step) ?? STEPS[0];
  const [rect, setRect] = useState<Rect | null>(null);
  const [cardStyle, setCardStyle] = useState<{ top: number; left: number; placement: string }>({ top: 24, left: 24, placement: "bottom" });

  useLayoutEffect(() => {
    const update = () => {
      const el = pickVisible(def.selector);
      if (!el) { setRect(null); return; }
      const r1 = el.getBoundingClientRect();
      let next: Rect = { top: r1.top - 6, left: r1.left - 6, width: r1.width + 12, height: r1.height + 12 };
      if (def.secondarySelector) {
        const el2 = pickVisible(def.secondarySelector);
        if (el2) {
          const r2 = el2.getBoundingClientRect();
          next = unionRects(next, { top: r2.top - 6, left: r2.left - 6, width: r2.width + 12, height: r2.height + 12 });
        }
      }
      setRect(next);

      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const cardW = Math.min(340, vw - 24);
      const cardH = 190;
      let placement = def.placement ?? "bottom";
      let top = next.top + next.height + 14;
      let left = next.left;

      if (placement === "top") top = next.top - cardH - 14;
      if (placement === "left") { top = next.top; left = next.left - cardW - 14; }
      if (placement === "right") { top = next.top; left = next.left + next.width + 14; }

      // fallback if off-screen
      if (placement === "left" && left < 12) { placement = "bottom"; top = next.top + next.height + 14; left = next.left; }
      if (placement === "right" && left + cardW > vw - 12) { placement = "bottom"; top = next.top + next.height + 14; left = next.left; }
      if (placement === "top" && top < 12) { placement = "bottom"; top = next.top + next.height + 14; }
      if (placement === "bottom" && top + cardH > vh - 12) { placement = "top"; top = next.top - cardH - 14; }

      top = clamp(top, 12, vh - cardH - 12);
      left = clamp(left, 12, vw - cardW - 12);
      setCardStyle({ top, left, placement });
    };

    update();
    const t = window.setTimeout(update, 80);
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    return () => { window.clearTimeout(t); window.removeEventListener("resize", update); window.removeEventListener("scroll", update, true); };
  }, [def]);

  useEffect(() => {
    // bring target into view
    const el = pickVisible(def.selector);
    if (el) {
      el.scrollIntoView?.({ block: "center", inline: "nearest", behavior: "smooth" });
    }
  }, [def]);

  const vw = typeof window !== "undefined" ? window.innerWidth : 0;
  const vh = typeof window !== "undefined" ? window.innerHeight : 0;
  const hole = rect
    ? {
        top: Math.max(0, rect.top),
        left: Math.max(0, rect.left),
        right: Math.max(0, vw - (rect.left + rect.width)),
        bottom: Math.max(0, vh - (rect.top + rect.height)),
        width: rect.width,
        height: rect.height,
      }
    : null;

  return (
    <div className="tour-overlay" aria-live="polite">
      {hole ? (
        <>
          <div className="tour-backdrop" style={{ top: 0, left: 0, right: 0, height: hole.top }} />
          <div className="tour-backdrop" style={{ top: hole.top, left: 0, width: hole.left, height: hole.height }} />
          <div className="tour-backdrop" style={{ top: hole.top, right: 0, width: hole.right, height: hole.height }} />
          <div className="tour-backdrop" style={{ top: hole.top + hole.height, left: 0, right: 0, bottom: 0 }} />
          <div className="tour-spotlight" style={{ top: rect!.top, left: rect!.left, width: rect!.width, height: rect!.height }} />
        </>
      ) : (
        <div className="tour-backdrop" style={{ inset: 0 }} />
      )}
      <div className="tour-card" style={{ top: cardStyle.top, left: cardStyle.left }} role="dialog" aria-modal="true" aria-label="Обучение">
        <div className="tour-card__step">Шаг {step}/4</div>
        <div className="tour-card__title">{def.title}</div>
        <div className="tour-card__text">{def.text}</div>
        <div className="tour-card__actions">
          <button type="button" className="tour-btn tour-btn--ghost" onClick={onSkip}>Пропустить обучение</button>
          {step === 2 && <button type="button" className="tour-btn tour-btn--ghost" onClick={onNext}>Далее</button>}
          {step === 4 ? (
            <button type="button" className="tour-btn tour-btn--primary" onClick={onComplete}>Всё понятно, играем!</button>
          ) : step !== 2 ? (
            <span className="tour-card__hint">Сделайте действие, чтобы продолжить</span>
          ) : null}
        </div>
      </div>
    </div>
  );
}
