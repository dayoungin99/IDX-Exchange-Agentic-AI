// Turns orchestrator results into short, phone-friendly WhatsApp messages.
//
// Two output styles:
//   "markdown" (default) — for OpenClaw. OpenClaw's WhatsApp channel converts the
//                          agent's Markdown reply into WhatsApp formatting, so
//                          **bold** becomes WhatsApp bold. (*text* would become italic.)
//   "native"             — WhatsApp's own syntax (*bold*), for previews or for
//                          sending directly without OpenClaw.

import type { AgentResult, OrchestratorResult } from "./orchestrator";
import type { MarketStats } from "./format_market_summary";
import { trendDirection } from "./format_market_summary";

export type WhatsAppStyle = "markdown" | "native";

// WhatsApp allows 4,096 characters; OpenClaw splits at 4,000 by default. Stay under both.
export const WHATSAPP_MAX_CHARS = 3500;
export const MAX_CARDS = 5;

const money = (n: unknown) => `$${Math.round(Number(n)).toLocaleString("en-US")}`;

function bold(text: string, style: WhatsAppStyle): string {
  return style === "markdown" ? `**${text}**` : `*${text}*`;
}

function num(value: unknown): string {
  const n = Number(value);
  return Number.isFinite(n) ? String(Number.isInteger(n) ? n : Number(n.toFixed(1))) : "?";
}

// ---------------------------------------------------------------------------
// Per-agent formatters
// ---------------------------------------------------------------------------

type Listing = Record<string, any>;

export function formatListingCard(l: Listing, style: WhatsAppStyle): string {
  const lines = [
    `🏠 ${bold(`${l.L_Address}, ${l.L_City}`, style)}`,
    `💰 ${money(l.price)} | ${num(l.beds)} bd / ${num(l.baths)} ba | ${l.sqft ? `${Number(l.sqft).toLocaleString("en-US")} sq ft` : "sq ft n/a"}`,
  ];

  const extras: string[] = [];
  if (l.PhotoCount !== undefined && l.PhotoCount !== null) extras.push(`📸 ${l.PhotoCount} photos`);
  if (l.DaysOnMarket !== undefined && l.DaysOnMarket !== null) extras.push(`📅 ${l.DaysOnMarket} days on market`);
  if (extras.length) lines.push(extras.join(" | "));

  return lines.join("\n");
}

function listingsOf(result: AgentResult): Listing[] | null {
  const data = result.data as { listings?: Listing[]; status?: string } | undefined;
  if (!data || data.status === "needs_info") return null;
  return Array.isArray(data.listings) ? data.listings : null;
}

function formatSearch(result: AgentResult, style: WhatsAppStyle): string {
  const listings = listingsOf(result);

  // Follow-up question ("What is your budget?") or a message without listings.
  if (!listings) return result.response;
  if (listings.length === 0) return "No active listings match those filters. Try a higher budget or fewer filters.";

  const shown = listings.slice(0, MAX_CARDS).map((l) => formatListingCard(l, style));
  const more = listings.length > MAX_CARDS ? `\n\n…and ${listings.length - MAX_CARDS} more. Reply with a filter (e.g. "under $900k" or "3 beds") to narrow it down.` : "";

  return `${shown.join("\n\n")}${more}`;
}

function formatMarket(result: AgentResult, style: WhatsAppStyle): string {
  const stats = result.data as MarketStats | undefined;
  if (!stats?.market_summary) return result.response;

  const s = stats.market_summary;
  const lines = [
    `📊 ${bold(`${stats.city} market (last 12 months)`, style)}`,
    `• Median price: ${stats.median_price ? money(stats.median_price) : "n/a"}`,
    `• Avg price: ${money(s.avg_close_price)} (${money(s.avg_price_per_sqft)}/sq ft)`,
    `• Days on market: ${s.avg_dom} avg`,
    `• List-to-close: ${s.list_to_close_pct}%`,
    `• Sold: ${s.sold_count.toLocaleString("en-US")} | Active now: ${stats.inventory_comparison.active_inventory.toLocaleString("en-US")}`,
  ];

  const trend = trendDirection(stats.monthly_trends);
  if (trend) {
    const icon = trend.label === "rising" ? "📈" : trend.label === "falling" ? "📉" : "➡️";
    const sign = trend.pct >= 0 ? "+" : "";
    lines.push(`${icon} Prices are ${bold(trend.label, style)} (${sign}${trend.pct.toFixed(1)}% over the last few months)`);
  }

  return lines.join("\n");
}

interface RecData {
  targetId: string;
  targetAddress: string | null;
  recommendations: {
    listing_id: string;
    address: string | null;
    city: string;
    price: number;
    similarity_score: number;
    comp_price: number;
    comp_count: number;
    delta_pct: number | null;
  }[];
}

function formatRecommendations(result: AgentResult, style: WhatsAppStyle): string {
  const data = result.data as RecData | undefined;
  if (!data?.recommendations) return result.response;

  const header = `✨ ${bold(`Similar to ${data.targetAddress ?? `listing ${data.targetId}`}`, style)}`;
  const cards = data.recommendations.slice(0, MAX_CARDS).map((r, i) => {
    const check =
      r.delta_pct === null
        ? "no recent comps"
        : `${Math.abs(r.delta_pct)}% ${r.delta_pct >= 0 ? "above" : "below"} comps (${r.comp_count} sales)`;

    return [
      `${i + 1}. ${bold(`${r.address ?? `Listing ${r.listing_id}`}, ${r.city}`, style)}`,
      `   💰 ${money(r.price)} | Match ${Math.round(r.similarity_score)}/100`,
      `   ⚖️ Price check: ${check}`,
    ].join("\n");
  });

  return `${header}\n\n${cards.join("\n\n")}`;
}

function formatAgentResult(result: AgentResult, style: WhatsAppStyle): string {
  switch (result.agent) {
    case "propertySearchAgent":
      return formatSearch(result, style);
    case "semanticSearchAgent": {
      const body = formatSearch(result, style);
      return listingsOf(result)?.length ? `🧭 ${bold("Best matches for your description", style)}\n\n${body}` : body;
    }
    case "marketStatsAgent":
      return formatMarket(result, style);
    case "recommendationAgent":
      return formatRecommendations(result, style);
    default:
      return result.response;
  }
}

// ---------------------------------------------------------------------------
// Whole reply
// ---------------------------------------------------------------------------

const SECTION_TITLES: Record<string, string> = {
  propertySearchAgent: "🔎 Listings",
  semanticSearchAgent: "🧭 Best matches",
  marketStatsAgent: "📊 Market",
  recommendationAgent: "✨ Similar listings",
  ragAgent: "📚 Answer",
  emailDraftAgent: "✉️ Email draft",
};

export function truncateForWhatsApp(text: string, limit = WHATSAPP_MAX_CHARS): string {
  if (text.length <= limit) return text;

  const note = "\n\n(Message shortened. Ask for fewer results or one topic at a time.)";
  const cut = text.slice(0, limit - note.length);
  // Cut at the last blank line so a card is not split in half.
  const lastBreak = cut.lastIndexOf("\n\n");
  return (lastBreak > limit / 2 ? cut.slice(0, lastBreak) : cut) + note;
}

export function formatForWhatsApp(result: OrchestratorResult, style: WhatsAppStyle = "markdown"): string {
  if (result.results.length === 0) return truncateForWhatsApp(result.response);

  // Mixed replies: one section per agent, each with its own header.
  if (result.results.length > 1) {
    const sections = result.results.map((r) => {
      const title = SECTION_TITLES[r.agent] ?? r.agent;
      // Market sections already start with their own 📊 header.
      const body = formatAgentResult(r, style);
      return r.agent === "marketStatsAgent" && body.startsWith("📊") ? body : `${bold(title, style)}\n${body}`;
    });
    return truncateForWhatsApp(sections.join("\n\n━━━━━━━━━━\n\n"));
  }

  return truncateForWhatsApp(formatAgentResult(result.results[0], style));
}
