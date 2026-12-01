// Formats the JSON produced by the Week 5 market statistics script.

export interface MarketStats {
  city: string;
  market_summary: {
    sold_count: number;
    avg_close_price: number;
    avg_price_per_sqft: number;
    avg_dom: number;
    list_to_close_pct: number;
  } | null;
  median_price: number | null;
  inventory_comparison: { active_inventory: number; sold_volume_12_months: number };
  year_over_year_trend: { year_over_year_price_change_pct: number | null };
  monthly_trends: { month: string; sales: number; avg_price: number; avg_dom: number }[];
}

const money = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;

// Compare the average price of the first and last (up to) 3 months in the trend window.
export function trendDirection(
  months: MarketStats["monthly_trends"]
): { pct: number; label: "rising" | "falling" | "roughly flat" } | null {
  if (months.length < 2) return null;

  const span = Math.min(3, Math.floor(months.length / 2));
  const avg = (rows: typeof months) => rows.reduce((sum, r) => sum + r.avg_price, 0) / rows.length;
  const first = avg(months.slice(0, span));
  const last = avg(months.slice(-span));
  const pct = ((last - first) / first) * 100;

  const label = pct > 2 ? "rising" : pct < -2 ? "falling" : "roughly flat";
  return { pct, label };
}

export function formatMarketSummary(stats: MarketStats): string {
  const s = stats.market_summary;

  if (!s) {
    return `No residential sales data found for ${stats.city} in the last 12 months.`;
  }

  const lines = [
    `Market summary for ${stats.city} (residential, last 12 months):`,
    `- Median close price: ${stats.median_price ? money(stats.median_price) : "n/a"}`,
    `- Average close price: ${money(s.avg_close_price)} (${money(s.avg_price_per_sqft)}/sq ft)`,
    `- Average days on market: ${s.avg_dom} days`,
    `- List-to-close ratio: ${s.list_to_close_pct}%`,
    `- Homes sold: ${s.sold_count.toLocaleString("en-US")} | Active listings: ${stats.inventory_comparison.active_inventory.toLocaleString("en-US")}`,
  ];

  const trend = trendDirection(stats.monthly_trends);
  if (trend) {
    const first = stats.monthly_trends[0].month;
    const last = stats.monthly_trends[stats.monthly_trends.length - 1].month;
    const sign = trend.pct >= 0 ? "+" : "";
    lines.push(
      `- Price trend (${first} to ${last}): ${trend.label}, ${sign}${trend.pct.toFixed(1)}% (first vs last 3 months)`
    );
  }

  const yoy = stats.year_over_year_trend.year_over_year_price_change_pct;
  lines.push(
    yoy === null || yoy === undefined
      ? "- Year-over-year: not available (no sales data for the previous 12 months)"
      : `- Year-over-year price change: ${yoy >= 0 ? "+" : ""}${yoy.toFixed(1)}%`
  );

  return lines.join("\n");
}
