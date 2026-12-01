# Schema Annotations — Field Usage Notes

How the assistant uses the two MLS tables, which fields each agent reads, and the data
quirks found while building it. Counts were measured on the local copy of the database
(December 2026).

| Table | Rows | Columns | Role |
|---|---:|---:|---|
| `rets_property` | 55,212 | 126 | Active listings: search, semantic search, recommendations, listing alerts |
| `california_sold` | 98,552 | 46 | Sold transactions: market statistics, comp validation, weekly reports |

---

## 1. `rets_property` — Active Listings

Many core search fields use IDX's legacy names instead of RESO-standard names, so they are
aliased in SQL (`L_SystemPrice AS price`, etc.).

| Column | Meaning | Used by | Notes |
|---|---|---|---|
| `L_ListingID` | MLS listing ID (VARCHAR) | all listing agents, embedding cache key | Stored as text; compare as strings. |
| `L_Address`, `L_City`, `L_Zip` | Address | search, cards, emails | `L_City` drives city filters and city detection. |
| `L_SystemPrice` | List price (INT) | search filter `≤ maxPrice`, sort, recommendations | Never null/0 for active rows. |
| `L_Keyword2` | Bedrooms (INT) | search filter `≥ beds`, recommendation score | 104 nulls; `0` = studio. |
| `LM_Dec_3` | Bathrooms (DECIMAL 4,1) | search filter `≥ baths` | Supports half baths (2.5). |
| `LM_Int2_3` | Living area, sq ft (INT) | search filter, recommendation score, cards | 204 rows null or 0 — recommendations skip them. |
| `L_Type_` | Property subtype | search filter (`type`) | Values: SingleFamilyResidence 37,561 · Condominium 11,820 · Townhouse 3,193 · ManufacturedOnLand 1,003 · Duplex 465 · … · 172 null. The parser maps "condo", "townhome", "single family", "land". |
| `L_Status` / `StandardStatus` | Listing status | every query (`L_Status = 'Active'`), Week 5 inventory (`StandardStatus`) | All 55,212 rows are `Active` in both columns, so the two are interchangeable in this snapshot. |
| `L_Remarks` | Listing description (FULLTEXT) | Week 6 embeddings (combined with type, city, beds, baths, sq ft, year, price) | 321 empty. |
| `PoolPrivateYN` | Private pool | search filter "with a pool" | ⚠ Stored as `'1'` (7,038), `''` (43,140) or NULL (5,034) — **never `"True"`**. The capstone matches `IN ('1','True')`; Weeks 3–11 compared to `"True"` and always returned 0 rows. |
| `ViewYN` | Has a view | search filter "with a view" | Same `'1'`/`''`/NULL encoding (34,129 / 17,300 / 3,783). |
| `FireplaceYN` | Fireplace | selected for display | Same encoding. |
| `PhotoCount` | Number of photos | listing cards (📸) | Required by the Week 4 deliverable. |
| `DaysOnMarket` | DOM at data pull | listing cards (📅) | |
| `ListingContractDate` | Listing date (DATE) | new-listing alerts (latest 7 days of data) | Latest value: 2026-09-18. |
| `YearBuilt`, `AssociationFee`, `LA1_UserFirstName`, `LO1_OrganizationName` | Extra details | selected by the search query | Not shown in cards yet. `AssociationFee` is parsed as "max HOA" but not applied as a filter. |

## 2. `california_sold` — Sold Transactions

Column names follow the RESO standard (also documented in the Trestle metadata used by the RAG agent).

| Column | Meaning | Used by | Notes |
|---|---|---|---|
| `ListingKey` | Listing ID (BIGINT) | — | See join note below. |
| `ClosePrice` | Final sale price | market stats, comps, weekly report | 2 null/0 — filtered with `ClosePrice > 0`. |
| `ListPrice` | List price at contract | list-to-close ratio (`ClosePrice / ListPrice`) | Never 0. |
| `OriginalListPrice` | First asking price | — | Could support price-cut analysis. |
| `CloseDate` | Close date (**VARCHAR**, `YYYY-MM-DD`) | every time window | ⚠ Text, not DATE; string comparison works because the format is fixed. Range 2026-03-18 → 2026-09; **4 mistyped future dates** (2028-06-30 Madera, 2030-09-09 Baldwin Park, 2030-12-30 Covina, 2072-06-29 Clovis). Weekly reports only use dates ≤ today. |
| `DaysOnMarket` | Days to contract (BIGINT) | average DOM | |
| `LivingArea` | Sq ft | price per sq ft, comp size band (±20%) | 77 null/0 — guarded with `NULLIF(LivingArea, 0)`. |
| `City`, `PostalCode` | Location | city filters, comps | Matches `rets_property.L_City` spelling. |
| `PropertyType` | Type | every query (`= 'Residential'`) | All 98,552 rows are `Residential` in this snapshot. |
| `BedroomsTotal`, `UnparsedAddress` | Details | weekly report "top sales" | |
| `PoolPrivateYN`, `ViewYN` | Flags | — | Same `'1'`/`''`/NULL encoding as `rets_property`. |
| `ListingContractDate`, `PurchaseContractDate` | Dates (VARCHAR) | — | |

## 3. Joining the Two Tables

The handbook's join pattern `CAST(r.L_ListingID AS UNSIGNED) = cs.ListingKey` matches **0 rows**:
the active and sold snapshots contain different properties. The assistant therefore links them
at the **market level** — the same `City`, `PropertyType = 'Residential'`, and a living-area band
of ±20% — which is how the Week 7 comp validation and the Week 11 reports work.

## 4. Metric Definitions

| Metric | SQL | Where |
|---|---|---|
| Median close price | window function over `ClosePrice` (middle row(s)) | Week 5 |
| Average price per sq ft | `AVG(ClosePrice / NULLIF(LivingArea, 0))` | Weeks 5, 7, 11 |
| List-to-close ratio | `AVG(ClosePrice / NULLIF(ListPrice, 0)) * 100` | Weeks 5, 11 (the primer calls it "sale-to-list ratio") |
| Price trend | average close price of first vs. last 3 months in the window; > +2% rising, < −2% falling | Week 9 formatter |
| Comp value | `avg $/sq ft of comps × listing sq ft`; delta = `(list − comp) / comp` | Week 7 |
| "This week" | 7 days ending at the latest `CloseDate` ≤ today for the city | Week 11 |

## 5. Lessons

- Check real values before writing filters: the `'1'` vs `"True"` mismatch silently returned empty results for weeks.
- Treat text dates with care: string comparison works, but typos (2072) still need a "not in the future" guard.
- The data is a snapshot (sales through September 2026), so "recent" windows are anchored to the latest data date, and year-over-year comparisons are unavailable.
