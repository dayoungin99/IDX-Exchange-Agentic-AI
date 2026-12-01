import { query } from "./db";

let cachedCities: string[] | null = null;

// All city names that appear in the sold or active listings tables.
export async function loadKnownCities(): Promise<string[]> {
  if (cachedCities) return cachedCities;

  const rows = await query<{ City: string }>(
    `SELECT DISTINCT City FROM california_sold WHERE City IS NOT NULL AND City <> ''
     UNION
     SELECT DISTINCT L_City FROM rets_property WHERE L_City IS NOT NULL AND L_City <> ''`
  );

  cachedCities = rows.map((r) => String(r.City).trim()).filter(Boolean);
  return cachedCities;
}

function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// Find the longest known city name mentioned in the text
// ("San Diego" wins over "Diego"; "Pasadena and tell me..." still finds "Pasadena").
export function detectCity(text: string, cities: string[]): string | null {
  const lower = text.toLowerCase();
  let best: string | null = null;

  for (const city of cities) {
    const pattern = new RegExp(`\\b${escapeRegex(city.toLowerCase())}\\b`);
    if (pattern.test(lower) && (!best || city.length > best.length)) {
      best = city;
    }
  }

  return best;
}
