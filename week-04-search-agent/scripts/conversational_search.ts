import { formatPropertyCards } from "./format_property_cards";
import { refineQuery } from "./refine_query";
import { getFollowUpQuestion, getMissingField } from "./follow_up";
import { searchActiveListings } from "./active_listings";
import { updateSession } from "./session";

export async function conversationalSearch(
  userId: string,
  message: string
) {
  const session = await refineQuery(userId, message);

  const followUp = getFollowUpQuestion(userId);

  // Remember which question was asked so the next short reply can answer it.
  updateSession(userId, { lastAsked: getMissingField(session) });

  if (followUp) {
    return {
      status: "needs_info",
      message: followUp,
      filters: session
    };
  }

  // Filters the user skipped ("any") stay undefined, so they are not applied.
  const listings = await searchActiveListings({
    city: session.city,
    maxPrice: session.maxPrice,
    beds: session.beds,
    baths: session.baths,
    type: session.type,
    pool: session.pool,
    hasView: session.hasView
  });

  return {
    status: "results",
    listings,
    message: formatPropertyCards(listings),
    filters: session
  };
}
