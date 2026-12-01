import { query } from "./db";
import { capRows } from "./email_guardrails";

export type PropertyFilters = {
	city?: string | null;
	maxPrice?: number | null;
	beds?: number | null;
	baths?: number | null;
	sqft?: number | null;
	type?: string | null;
	pool?: string | null;
	hasView?: string | null;
	maxHoa?: number | null;
};

export type ListingRow = Record<string, unknown>;

export async function searchActiveListings(filters: PropertyFilters, page = 1,
limit = 10) {
	// Guardrail: never return more than 50 rows per query.
	limit = capRows(limit);
	const offset = (Math.max(1, Math.floor(page)) - 1) * limit;
	let sql = `
		SELECT
			L_ListingID, L_DisplayId, L_Address, L_City, L_Zip,
			L_SystemPrice AS price, L_Keyword2 AS beds, LM_Dec_3 AS baths,
			LM_Int2_3 AS sqft, L_Type_ AS type, L_Status AS status,
			LMD_MP_Latitude AS lat, LMD_MP_Longitude AS lng,
			YearBuilt, AssociationFee, DaysOnMarket,
			PoolPrivateYN, ViewYN, FireplaceYN, PhotoCount,
			LA1_UserFirstName, LA1_UserLastName, LO1_OrganizationName
		FROM rets_property WHERE L_Status = "Active"
	`;
	const params: any[] = [];

	if (filters.city) { sql += " AND L_City = ?";
params.push(filters.city); }
	if (filters.maxPrice) { sql += " AND L_SystemPrice <= ?";
params.push(filters.maxPrice); }
	if (filters.beds) { sql += " AND L_Keyword2 >= ?";
params.push(filters.beds); }
	if (filters.baths) { sql += " AND LM_Dec_3 >= ?";
params.push(filters.baths); }
	if (filters.sqft) { sql += " AND LM_Int2_3 >= ?";
params.push(filters.sqft); }
	if (filters.type) { sql += " AND L_Type_ = ?";
params.push(filters.type); }
	// The MLS data stores yes/no flags as '1' (yes), '' or NULL, not "True",
	// so match both forms instead of comparing to the parser's "True".
	if (filters.pool) { sql += " AND PoolPrivateYN IN ('1', 'True')"; }
	if (filters.hasView) { sql += " AND ViewYN IN ('1', 'True')"; }

	sql += " ORDER BY L_SystemPrice ASC LIMIT ? OFFSET ?";
	params.push(limit, offset);

	return query<ListingRow>(sql, params);
}
