export function productEmoji(name: string, category?: string): string {
  const n = name.toLowerCase();
  if (n.includes("кофе")) return "☕";
  if (n.includes("сок")) return "🧃";
  if (n.includes("вода") || n.includes("напит")) return "💧";
  if (n.includes("йогурт") || n.includes("молок") || category === "Молочка") return "🥛";
  if (n.includes("хлеб")) return "🍞";
  if (n.includes("печень")) return "🍪";
  if (n.includes("шоколад") || n.includes("сладост")) return "🍫";
  if (n.includes("чипс") || n.includes("снек")) return "🥨";
  switch (category) {
    case "Еда":
      return "🥐";
    case "Напитки":
      return "🥤";
    case "Молочка":
      return "🥛";
    case "Сладости":
      return "🍬";
    case "Снеки":
      return "🥨";
    default:
      return "📦";
  }
}
