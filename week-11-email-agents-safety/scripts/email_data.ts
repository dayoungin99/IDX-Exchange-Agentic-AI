// Database queries that fill the email templates. All parameterized, all capped at 50 rows.

import { query } from "./db";
import { capRows } from "./email_guardrails";
import type { WeeklySales, ListingSummary } from "./email_templates";
import type { PropertyFilters } from "./active_listings";

// Latest 7-day window of residential sales for a city, from california_sold.
// The data is a snapshot, so "this week" means the 7 days ending at the most recent
// close date that is not in the future (the table has a few mistyped future dates).
export async function getWeeklySales(city: string): Promise<WeeklySales | null> {
  const [latest] = await query<{ lastDate: string | null }>(
    `SELECT MAX(CloseDate) AS lastDate
       FROM california_sold
      WHERE City = ? AND PropertyType = 'Residential' AND ClosePrice > 0
        AND CloseDate <= DATE_FORMAT(CURDATE(), '%Y-%m-%d')`,
    [city]
  );
  if (!latest?.lastDate) return null;

  const end = String(latest.lastDate).slice(0, 10);
  const startDate = new Date(`${end}T00:00:00Z`);
  startDate.setUTCDate(startDate.getUTCDate() - 6);
  const start = startDate.toISOString().slice(0, 10);

  const where = `City = ? AND PropertyType = 'Residential' AND ClosePrice > 0 AND CloseDate BETWEEN ? AND ?`;

  const [summary] = await query<{
    sales: number; avg_price: number | null; ppsf: number | null; avg_dom: number | null; ltc: number | null;
  }>(
    `SELECT COUNT(*) AS sales,
            ROUND(AVG(ClosePrice)) AS avg_price,
            ROUND(AVG(ClosePrice / NULLIF(LivingArea, 0))) AS ppsf,
            ROUND(AVG(DaysOnMarket), 1) AS avg_dom,
            ROUND(AVG(ClosePrice / NULLIF(ListPrice, 0)) * 100, 1) AS ltc
       FROM california_sold WHERE ${where}`,
    [city, start, end]
  );

  const top = await query<{ UnparsedAddress: string; ClosePrice: number; BedroomsTotal: number | null; LivingArea: number | null; CloseDate: string }>(
    `SELECT UnparsedAddress, ClosePrice, BedroomsTotal, LivingArea, CloseDate
       FROM california_sold WHERE ${where}
      ORDER BY ClosePrice DESC
      LIMIT ${capRows(5)}`,
    [city, start, end]
  );

  const n = (v: unknown) => (v === null || v === undefined ? null : Number(v));

  return {
    weekStart: start,
    weekEnd: end,
    sales: Number(summary?.sales ?? 0),
    avgPrice: n(summary?.avg_price),
    avgPricePerSqft: n(summary?.ppsf),
    avgDom: n(summary?.avg_dom),
    listToClosePct: n(summary?.ltc),
    topSales: top.map((t) => ({
      address: t.UnparsedAddress,
      price: Number(t.ClosePrice),
      beds: n(t.BedroomsTotal),
      sqft: n(t.LivingArea),
      closeDate: String(t.CloseDate).slice(0, 10),
    })),
  };
}

// Active listings that match a saved search and were listed in the latest `days` days of data.
export async function getNewListings(
  filters: PropertyFilters & { city: string },
  days = 7,
  limit = 20
): Promise<{ since: string; total: number; listings: ListingSummary[] }> {
  const [latest] = await query<{ lastDate: string | Date | null }>(
    `SELECT MAX(ListingContractDate) AS lastDate FROM rets_property
      WHERE L_Status = 'Active' AND L_City = ? AND ListingContractDate <= CURDATE()`,
    [filters.city]
  );
  if (!latest?.lastDate) return { since: "n/a", total: 0, listings: [] };

  const lastDate = new Date(latest.lastDate);
  lastDate.setUTCDate(lastDate.getUTCDate() - (days - 1));
  const since = lastDate.toISOString().slice(0, 10);

  let where = "L_Status = 'Active' AND L_City = ? AND ListingContractDate >= ?";
  const params: unknown[] = [filters.city, since];

  if (filters.maxPrice) { where += " AND L_SystemPrice <= ?"; params.push(filters.maxPrice); }
  if (filters.beds) { where += " AND L_Keyword2 >= ?"; params.push(filters.beds); }
  if (filters.baths) { where += " AND LM_Dec_3 >= ?"; params.push(filters.baths); }
  if (filters.type) { where += " AND L_Type_ = ?"; params.push(filters.type); }

  const [count] = await query<{ total: number }>(`SELECT COUNT(*) AS total FROM rets_property WHERE ${where}`, params);

  // LIMIT is inlined from capRows() (an integer 1..50), not from user input.
  const listings = await query<ListingSummary>(
    `SELECT L_ListingID, L_Address, L_City, L_SystemPrice AS price, L_Keyword2 AS beds,
            LM_Dec_3 AS baths, LM_Int2_3 AS sqft, PhotoCount, DaysOnMarket,
            DATE_FORMAT(ListingContractDate, '%Y-%m-%d') AS ListingContractDate
       FROM rets_property WHERE ${where}
      ORDER BY ListingContractDate DESC, L_SystemPrice ASC
      LIMIT ${capRows(limit)}`,
    params
  );

  return { since, total: Number(count?.total ?? listings.length), listings };
}
