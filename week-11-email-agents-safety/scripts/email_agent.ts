// emailDraftAgent: turns "email ... to someone@example.com" into a stored draft.
// It NEVER sends. The user must reply "approve <ID>" (see email_workflow.ts).

import type { AgentContext, AgentResult } from "./orchestrator";
import type { UserSession } from "./session";
import type { MarketStats } from "./format_market_summary";
import type { PropertyFilters } from "./active_listings";
import { DraftStore } from "./email_store";
import type { DraftKind } from "./email_store";
import { createEmailDraft } from "./email_workflow";
import { DRAFT_TTL_HOURS } from "./email_guardrails";
import {
  weeklyMarketReport,
  listingAlert,
  propertySummary,
  recommendationDigest,
} from "./email_templates";
import type { EmailContent, WeeklySales, ListingSummary, RecommendationSummary } from "./email_templates";

export interface EmailAgentDeps {
  store: DraftStore;
  getSession: (userId: string) => UserSession;
  detectCity: (text: string) => Promise<string | null>;
  getMarketStats: (city: string) => Promise<MarketStats>;
  getWeeklySales: (city: string) => Promise<WeeklySales | null>;
  getNewListings: (filters: PropertyFilters & { city: string }) => Promise<{ since: string; total: number; listings: ListingSummary[] }>;
  getRecommendations: (text: string, userId: string) => Promise<{ targetLabel: string; recs: RecommendationSummary[] } | string>;
}

const EMAIL_ADDRESS = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/;
const PREVIEW_CHARS = 1200;

export function detectEmailKind(text: string, session: UserSession): DraftKind | null {
  if (/\b(similar|recommend\w*|digest)\b/i.test(text)) return "recommendation_digest";
  if (/\b(alerts?|new listings?)\b/i.test(text)) return "listing_alert";
  if (/\b(market|report|trends?|stats|statistics)\b/i.test(text)) return "market_report";
  if (/\b(summary|these|listings|results|properties)\b/i.test(text) && (session.lastResults?.length ?? 0) > 0) {
    return "property_summary";
  }
  return null;
}

function describeSearch(f: PropertyFilters & { city: string }): string {
  const parts = [f.city];
  if (f.maxPrice) parts.push(`under $${Number(f.maxPrice).toLocaleString("en-US")}`);
  if (f.beds) parts.push(`${f.beds}+ beds`);
  if (f.baths) parts.push(`${f.baths}+ baths`);
  if (f.type) parts.push(String(f.type).replace(/([a-z])([A-Z])/g, "$1 $2"));
  return parts.join(", ");
}

function reply(response: string, data?: unknown): AgentResult {
  return { agent: "emailDraftAgent", response, data };
}

export function makeEmailDraftAgent(deps: EmailAgentDeps) {
  return async function emailDraftAgent(text: string, userId: string, _ctx?: AgentContext): Promise<AgentResult> {
    const session = deps.getSession(userId);
    const kind = detectEmailKind(text, session);
    const mentionedCity = await deps.detectCity(text);

    if (!kind && !mentionedCity) {
      return reply(
        "What should the email be? For example:\n" +
          '• "Email a weekly market report for Irvine to client@example.com"\n' +
          '• "Email new listing alerts for my search to client@example.com"\n' +
          '• "Email a summary of these listings to client@example.com"\n' +
          '• "Email homes similar to 1118422731 to client@example.com"'
      );
    }

    const to = text.match(EMAIL_ADDRESS)?.[0];
    if (!to) {
      return reply('Who should I send it to? Please include an email address, e.g. "... to client@example.com".');
    }

    let content: EmailContent;
    const effectiveKind: DraftKind = kind ?? "market_report";

    switch (effectiveKind) {
      case "market_report": {
        const city = mentionedCity ?? session.city;
        if (!city) return reply("Which city should the weekly market report cover?");
        const [stats, week] = await Promise.all([deps.getMarketStats(city), deps.getWeeklySales(city)]);
        if (!week) return reply(`I couldn't find recent residential sales for ${city}, so there is no report to draft.`);
        content = weeklyMarketReport(city, stats, week);
        break;
      }

      case "listing_alert": {
        const city = mentionedCity ?? session.city;
        if (!city) return reply("Which city should the listing alert watch?");
        const filters = {
          city,
          maxPrice: session.city === city ? session.maxPrice : undefined,
          beds: session.city === city ? session.beds : undefined,
          baths: session.city === city ? session.baths : undefined,
          type: session.city === city ? session.type : undefined,
        };
        const { since, total, listings } = await deps.getNewListings(filters);
        if (total === 0) {
          // Nothing new: don't create an empty alert email.
          return reply(`No new listings match ${describeSearch(filters)} since ${since}, so there is no alert to send.`);
        }
        content = listingAlert(describeSearch(filters), listings, since, total);
        break;
      }

      case "property_summary": {
        content = propertySummary(session.lastResults as ListingSummary[]);
        break;
      }

      case "recommendation_digest": {
        const recs = await deps.getRecommendations(text, userId);
        if (typeof recs === "string") return reply(recs);
        content = recommendationDigest(recs.targetLabel, recs.recs);
        break;
      }
    }

    const result = createEmailDraft({ userId, kind: effectiveKind, to, ...content }, { store: deps.store });
    if (!result.ok || !result.draft) return reply(result.message);

    const d = result.draft;
    const preview = d.text.length > PREVIEW_CHARS ? `${d.text.slice(0, PREVIEW_CHARS)}\n…` : d.text;

    return reply(
      [
        `✉️ Draft ${d.id} — waiting for your approval (NOT sent)`,
        `To: ${d.to}`,
        `Subject: ${d.subject}`,
        "",
        preview,
        "",
        `Reply "approve ${d.id}" to send it, or "cancel ${d.id}" to discard it. Drafts expire in ${DRAFT_TTL_HOURS} hours.`,
      ].join("\n"),
      { draftId: d.id, status: d.status, kind: d.kind, to: d.to, subject: d.subject }
    );
  };
}
