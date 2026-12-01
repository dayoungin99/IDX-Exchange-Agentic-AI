import { parsePropertyQuery } from "./parse_property_query";
import { getSession, updateSession, clearSession } from "./session";
import type { FollowUpField, UserSession } from "./session";

const RESET_PATTERN = /\b(start over|new search|reset|clear (?:my )?search)\b/i;
const NO_PREFERENCE_PATTERN =
  /\b(any|anything|no preference|doesn'?t matter|does not matter|no limit|whatever|either|skip|not sure)\b/i;

// "1.2M", "$1.2 million", "900k", "1,200,000" -> dollars. Bare small numbers ("3") are ignored.
function parseBudgetAnswer(message: string): number | null {
  const match = message.match(/\$?\s*(\d[\d,]*(?:\.\d+)?)\s*(k|m|million|thousand)?\b/i);
  if (!match) return null;

  let amount = Number(match[1].replace(/,/g, ""));
  const unit = match[2]?.toLowerCase();

  if (unit === "k" || unit === "thousand") amount *= 1_000;
  else if (unit === "m" || unit === "million") amount *= 1_000_000;
  else if (amount < 10_000) return null;

  return Math.round(amount);
}

// "3", "3+", "at least 3", "3 or more" -> 3
function parseBedsAnswer(message: string): number | null {
  const match = message.match(/^\s*(?:at least\s+)?(\d{1,2})\s*(?:\+|or more)?\s*[.!]?\s*$/i);
  return match ? Number(match[1]) : null;
}

function parseTypeAnswer(message: string): string | null {
  const text = message.toLowerCase();
  if (/\bcondo/.test(text)) return "Condominium";
  if (/\btown\s?(home|house)/.test(text)) return "Townhouse";
  if (/\b(single[\s-]?family|house|sfr)\b/.test(text)) return "SingleFamilyResidence";
  if (/\bland\b/.test(text)) return "UnimprovedLand";
  return null;
}

// A short reply like "Irvine" or "Newport Beach" to "Which city?"
function parseCityAnswer(message: string): string | null {
  const text = message.trim().replace(/[.!?]+$/, "");
  if (!/^[A-Za-z][A-Za-z\s'-]*$/.test(text) || text.split(/\s+/).length > 4) return null;
  return text.replace(/\b\w/g, (c) => c.toUpperCase());
}

function contextualAnswer(
  field: FollowUpField,
  message: string
): Partial<UserSession> {
  switch (field) {
    case "maxPrice": {
      const maxPrice = parseBudgetAnswer(message);
      return maxPrice ? { maxPrice } : {};
    }
    case "beds": {
      const beds = parseBedsAnswer(message);
      return beds ? { beds } : {};
    }
    case "type": {
      const type = parseTypeAnswer(message);
      return type ? { type } : {};
    }
    case "city": {
      const city = parseCityAnswer(message);
      return city ? { city } : {};
    }
  }
}

export async function refineQuery(userId: string, message: string) {
  if (RESET_PATTERN.test(message)) {
    clearSession(userId);
  }

  const newFilters = await parsePropertyQuery(message);

  const updates: Partial<UserSession> = Object.fromEntries(
    Object.entries(newFilters).filter(
      ([, value]) => value !== undefined && value !== null
    )
  );

  // A different city means a new search: drop the old budget, type, beds, etc.
  const current = getSession(userId);
  if (
    updates.city &&
    current.city &&
    updates.city.toLowerCase() !== current.city.toLowerCase()
  ) {
    clearSession(userId);
  }

  // Interpret short replies ("1.2 million", "3", "any") as answers to the question just asked.
  const pending = getSession(userId).lastAsked;
  if (pending && updates[pending] === undefined) {
    const answer = contextualAnswer(pending, message);

    if (Object.keys(answer).length > 0) {
      Object.assign(updates, answer);
    } else if (pending !== "city" && NO_PREFERENCE_PATTERN.test(message)) {
      const skipped = getSession(userId).skipped ?? [];
      updates.skipped = [...new Set([...skipped, pending])];
    }
  }

  updateSession(userId, updates);

  return getSession(userId);
}
