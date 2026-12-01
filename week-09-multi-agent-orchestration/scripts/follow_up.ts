import { getSession } from "./session";
import type { FollowUpField, UserSession } from "./session";

const FOLLOW_UP_ORDER: FollowUpField[] = ["city", "maxPrice", "type", "beds"];

const QUESTIONS: Record<FollowUpField, string> = {
  city: "Which city are you interested in?",
  maxPrice: "What is your budget?",
  type: "Any preferences — condo, townhome, or single family?",
  beds: "How many bedrooms do you need?",
};

// The next filter the agent still needs to ask about, or null if the search can run.
export function getMissingField(session: UserSession): FollowUpField | null {
  const skipped = session.skipped ?? [];

  for (const field of FOLLOW_UP_ORDER) {
    // City is required: the search is always scoped to one city.
    if (field !== "city" && skipped.includes(field)) continue;
    if (session[field] === undefined || session[field] === null) return field;
  }

  return null;
}

export function getFollowUpQuestion(userId: string): string | null {
  const field = getMissingField(getSession(userId));
  return field ? QUESTIONS[field] : null;
}
