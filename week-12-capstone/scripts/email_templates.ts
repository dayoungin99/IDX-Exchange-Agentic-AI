// Email templates for the four handbook use cases. Each returns a subject plus
// plain-text and HTML bodies. Every value from the database is HTML-escaped.

import type { MarketStats } from "./format_market_summary";
import { trendDirection } from "./format_market_summary";

export interface EmailContent {
  subject: string;
  text: string;
  html: string;
}

export interface WeeklySales {
  weekStart: string;
  weekEnd: string;
  sales: number;
  avgPrice: number | null;
  avgPricePerSqft: number | null;
  avgDom: number | null;
  listToClosePct: number | null;
  topSales: { address: string; price: number; beds: number | null; sqft: number | null; closeDate: string }[];
}

export interface ListingSummary {
  L_ListingID?: string;
  L_Address: unknown;
  L_City: unknown;
  price: unknown;
  beds?: unknown;
  baths?: unknown;
  sqft?: unknown;
  PhotoCount?: unknown;
  DaysOnMarket?: unknown;
  ListingContractDate?: unknown;
}

export interface RecommendationSummary {
  listing_id: string;
  address: string | null;
  city: string;
  price: number;
  similarity_score: number;
  comp_price: number;
  comp_count: number;
  delta_pct: number | null;
}

export const MAX_EMAIL_LISTINGS = 10;

export function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const money = (n: unknown) =>
  n === null || n === undefined || !Number.isFinite(Number(n)) ? "n/a" : `$${Math.round(Number(n)).toLocaleString("en-US")}`;

const FOOTER_TEXT =
  "Data: IDX Exchange MLS records (rets_property, california_sold). Figures are averages from recorded sales and are not an appraisal.";

function layout(title: string, bodyHtml: string): string {
  return `<!doctype html>
<html><body style="margin:0;padding:24px;background:#f4f5f7;font-family:Arial,Helvetica,sans-serif;color:#1f2933;">
<div style="max-width:640px;margin:0 auto;background:#ffffff;border-radius:8px;padding:28px;">
<h1 style="font-size:22px;margin:0 0 16px;">${escapeHtml(title)}</h1>
${bodyHtml}
<p style="font-size:12px;color:#7b8794;margin-top:28px;border-top:1px solid #e4e7eb;padding-top:12px;">${escapeHtml(FOOTER_TEXT)}</p>
</div></body></html>`;
}

function metricsTable(rows: [string, string][]): string {
  const cells = rows
    .map(
      ([label, value]) =>
        `<tr><td style="padding:6px 12px 6px 0;color:#52606d;">${escapeHtml(label)}</td><td style="padding:6px 0;font-weight:bold;">${escapeHtml(value)}</td></tr>`
    )
    .join("");
  return `<table style="border-collapse:collapse;margin-bottom:16px;">${cells}</table>`;
}

function listingLine(l: ListingSummary): string {
  const parts = [money(l.price), `${l.beds ?? "?"} bd / ${l.baths ?? "?"} ba`];
  if (l.sqft) parts.push(`${Number(l.sqft).toLocaleString("en-US")} sq ft`);
  if (l.DaysOnMarket !== undefined && l.DaysOnMarket !== null) parts.push(`${l.DaysOnMarket} days on market`);
  return `${l.L_Address}, ${l.L_City} — ${parts.join(" | ")}`;
}

function listingsHtml(listings: ListingSummary[]): string {
  return `<ol style="padding-left:20px;">${listings
    .map((l) => `<li style="margin-bottom:8px;"><strong>${escapeHtml(`${l.L_Address}, ${l.L_City}`)}</strong><br>${escapeHtml(listingLine(l).split(" — ")[1])}</li>`)
    .join("")}</ol>`;
}

// ---------------------------------------------------------------------------
// 1. Weekly market report (california_sold)
// ---------------------------------------------------------------------------

export function weeklyMarketReport(city: string, stats: MarketStats, week: WeeklySales): EmailContent {
  const subject = `Weekly Market Report: ${city} (week of ${week.weekStart})`;
  const s = stats.market_summary;
  const trend = trendDirection(stats.monthly_trends);

  const weekRows: [string, string][] = [
    ["Homes sold", String(week.sales)],
    ["Average close price", money(week.avgPrice)],
    ["Average price per sq ft", money(week.avgPricePerSqft)],
    ["Average days on market", week.avgDom === null ? "n/a" : `${week.avgDom} days`],
    ["List-to-close ratio", week.listToClosePct === null ? "n/a" : `${week.listToClosePct}%`],
  ];

  const yearRows: [string, string][] = s
    ? [
        ["Median close price", money(stats.median_price)],
        ["Average close price", `${money(s.avg_close_price)} (${money(s.avg_price_per_sqft)}/sq ft)`],
        ["Average days on market", `${s.avg_dom} days`],
        ["List-to-close ratio", `${s.list_to_close_pct}%`],
        ["Homes sold / active listings", `${s.sold_count.toLocaleString("en-US")} / ${stats.inventory_comparison.active_inventory.toLocaleString("en-US")}`],
        ["Price trend", trend ? `${trend.label} (${trend.pct >= 0 ? "+" : ""}${trend.pct.toFixed(1)}%)` : "n/a"],
      ]
    : [];

  const topLines = week.topSales.map(
    (t) => `${t.address} — ${money(t.price)}${t.beds ? `, ${t.beds} bd` : ""}${t.sqft ? `, ${Math.round(t.sqft).toLocaleString("en-US")} sq ft` : ""} (closed ${t.closeDate})`
  );

  const text = [
    subject,
    "",
    `THIS WEEK (${week.weekStart} to ${week.weekEnd})`,
    ...weekRows.map(([k, v]) => `- ${k}: ${v}`),
    ...(topLines.length ? ["", "Top sales this week:", ...topLines.map((l, i) => `${i + 1}. ${l}`)] : []),
    "",
    "LAST 12 MONTHS",
    ...(yearRows.length ? yearRows.map(([k, v]) => `- ${k}: ${v}`) : ["- No residential sales data for the last 12 months."]),
    "",
    FOOTER_TEXT,
  ].join("\n");

  const html = layout(
    subject,
    `<h2 style="font-size:16px;margin:0 0 8px;">This week (${escapeHtml(week.weekStart)} to ${escapeHtml(week.weekEnd)})</h2>
${metricsTable(weekRows)}
${topLines.length ? `<h3 style="font-size:14px;margin:0 0 6px;">Top sales this week</h3><ol style="padding-left:20px;">${topLines.map((l) => `<li>${escapeHtml(l)}</li>`).join("")}</ol>` : ""}
<h2 style="font-size:16px;margin:20px 0 8px;">Last 12 months</h2>
${yearRows.length ? metricsTable(yearRows) : "<p>No residential sales data for the last 12 months.</p>"}`
  );

  return { subject, text, html };
}

// ---------------------------------------------------------------------------
// 2. New listing alert (rets_property)
// ---------------------------------------------------------------------------

export function listingAlert(
  searchDescription: string,
  listings: ListingSummary[],
  since: string,
  total = listings.length
): EmailContent {
  const shown = listings.slice(0, MAX_EMAIL_LISTINGS);
  const more = Math.max(0, total - shown.length);
  const subject = `New Listing Alert: ${total} new ${total === 1 ? "match" : "matches"} for ${searchDescription}`;

  const text = [
    subject,
    "",
    `Listings added since ${since} that match your saved search (${searchDescription}):`,
    "",
    ...(shown.length ? shown.map((l, i) => `${i + 1}. ${listingLine(l)}`) : ["No new matches this time."]),
    ...(more > 0 ? [`...and ${more} more.`] : []),
    "",
    FOOTER_TEXT,
  ].join("\n");

  const html = layout(
    subject,
    `<p>Listings added since ${escapeHtml(since)} that match your saved search (<strong>${escapeHtml(searchDescription)}</strong>):</p>
${shown.length ? listingsHtml(shown) : "<p>No new matches this time.</p>"}
${more > 0 ? `<p>…and ${more} more.</p>` : ""}`
  );

  return { subject, text, html };
}

// ---------------------------------------------------------------------------
// 3. Property summary (last search results)
// ---------------------------------------------------------------------------

export function propertySummary(listings: ListingSummary[]): EmailContent {
  const shown = listings.slice(0, MAX_EMAIL_LISTINGS);
  const city = String(shown[0]?.L_City ?? "your search");
  const subject = `Property Summary: ${shown.length} ${shown.length === 1 ? "listing" : "listings"} in ${city}`;

  const text = [subject, "", ...shown.map((l, i) => `${i + 1}. ${listingLine(l)}`), "", FOOTER_TEXT].join("\n");
  const html = layout(subject, listingsHtml(shown));

  return { subject, text, html };
}

// ---------------------------------------------------------------------------
// 4. Personalized recommendation digest (rets_property + california_sold comps)
// ---------------------------------------------------------------------------

export function recommendationDigest(targetLabel: string, recs: RecommendationSummary[]): EmailContent {
  const shown = recs.slice(0, MAX_EMAIL_LISTINGS);
  const subject = `Your Recommendations: homes similar to ${targetLabel}`;

  const check = (r: RecommendationSummary) =>
    r.delta_pct === null
      ? "no recent comps to validate the price"
      : `asking price is ${Math.abs(r.delta_pct)}% ${r.delta_pct >= 0 ? "above" : "below"} the comp value of ${money(r.comp_price)} (${r.comp_count} recent sales)`;

  const line = (r: RecommendationSummary) =>
    `${r.address ?? `Listing ${r.listing_id}`}, ${r.city} — ${money(r.price)}, match ${Math.round(r.similarity_score)}/100. Price check: ${check(r)}`;

  const text = [subject, "", ...shown.map((r, i) => `${i + 1}. ${line(r)}`), "", FOOTER_TEXT].join("\n");
  const html = layout(
    subject,
    `<ol style="padding-left:20px;">${shown
      .map(
        (r) =>
          `<li style="margin-bottom:10px;"><strong>${escapeHtml(`${r.address ?? `Listing ${r.listing_id}`}, ${r.city}`)}</strong><br>${escapeHtml(money(r.price))} · match ${escapeHtml(Math.round(r.similarity_score))}/100<br>Price check: ${escapeHtml(check(r))}</li>`
      )
      .join("")}</ol>`
  );

  return { subject, text, html };
}
