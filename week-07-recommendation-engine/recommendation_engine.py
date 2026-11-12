import json
import sys
from pathlib import Path

import numpy as np
from sklearn.metrics.pairwise import cosine_similarity

# Week 6 directory
WEEK6_DIR = Path(__file__).resolve().parent.parent / "week-06-embedding-vector-search"
CACHE_PATH = WEEK6_DIR / "embedding_cache.json"

# Import Week 6 database function
sys.path.insert(0, str(WEEK6_DIR))
from embedding_search import get_active_listings


def load_embedding_cache() -> dict:
    """Load previously generated property embeddings from Week 6."""
    if not CACHE_PATH.exists():
        raise FileNotFoundError(f"Embedding cache not found: {CACHE_PATH}")

    with open(CACHE_PATH, "r") as f:
        return json.load(f)


def calculate_similarity_score(
    target: dict,
    candidate: dict,
    target_emb: list[float],
    candidate_emb: list[float]
) -> float:
    score = 0.0

    # Structured similarity (60% of total score)
    price_diff = abs(target["L_SystemPrice"] - candidate["L_SystemPrice"])

    if price_diff < 50_000:
        score += 20
    elif price_diff < 150_000:
        score += 12
    elif price_diff < 300_000:
        score += 5

    if target["L_Keyword2"] == candidate["L_Keyword2"]:
        score += 15

    if target["L_City"] == candidate["L_City"]:
        score += 15

    sqft_diff = abs(target["LM_Int2_3"] - candidate["LM_Int2_3"])

    if sqft_diff < 300:
        score += 10
    elif sqft_diff < 700:
        score += 5

    # Semantic similarity (40% of total score)
    sem_sim = cosine_similarity(
        np.array(target_emb).reshape(1, -1),
        np.array(candidate_emb).reshape(1, -1)
    )[0][0]

    score += sem_sim * 40

    return round(score, 2)

def recommend_properties(target_id: str, top_k: int = 5) -> list[dict]:
    """Recommend the most similar cached active properties."""

    cache = load_embedding_cache()
    listings = get_active_listings()

    cached_listings = {
        str(row["L_ListingID"]): row
        for row in listings
        if str(row["L_ListingID"]) in cache
    }

    if target_id not in cached_listings:
        raise ValueError(f"Target listing not found in active cache: {target_id}")

    target = cached_listings[target_id]
    recommendations = []

    for candidate_id, candidate in cached_listings.items():

        if candidate_id == target_id:
            continue

        if any(
            row.get(field) is None
            for row in (target, candidate)
            for field in ("L_SystemPrice", "LM_Int2_3")
        ):
            continue

        score = calculate_similarity_score(
            target,
            candidate,
            cache[target_id],
            cache[candidate_id],
        )

        recommendations.append({
            "listing_id": candidate_id,
            "city": candidate["L_City"],
            "price": candidate["L_SystemPrice"],
            "score": score,
        })

    recommendations.sort(key=lambda x: x["score"], reverse=True)

    return recommendations[:top_k]

def validate_with_comps(city: str, sqft: int, price: int, conn) -> dict:
    """Check if recommended price is supported by recent comps."""

    sql = """
        SELECT
            AVG(ClosePrice / NULLIF(LivingArea, 0)) AS avg_ppsf,
            COUNT(*) AS comp_count
        FROM california_sold
        WHERE City = %s
          AND PropertyType = 'Residential'
          AND LivingArea BETWEEN %s AND %s
          AND ClosePrice > 0
          AND STR_TO_DATE(CloseDate, %s)
              BETWEEN DATE_SUB(CURDATE(), INTERVAL 6 MONTH)
              AND CURDATE()
    """

    cursor = conn.cursor(dictionary=True)

    try:
        cursor.execute(
		sql,
		[city, sqft * 0.8, sqft * 1.2, "%Y-%m-%d"]
	)
        result = cursor.fetchone()
    finally:
        cursor.close()

    avg_ppsf = result["avg_ppsf"] or 0
    comp_count = result["comp_count"]

    comp_price = avg_ppsf * sqft

    if comp_price > 0:
        delta_pct = round(
            (price - comp_price) / comp_price * 100, 1
        )
    else:
        delta_pct = None

    return {
        "comp_price": round(comp_price),
        "list_price": price,
        "comp_count": comp_count,
        "delta_pct": delta_pct,
    }

def recommend_with_comps(target_id: str, conn, top_k: int = 5) -> list[dict]:
    """Recommend similar properties and validate their prices with sold comps."""

    # Step 1: Get Top 5 recommendations
    recommendations = recommend_properties(target_id, top_k)

    # Step 2: Get active property details
    listings = get_active_listings()

    listing_map = {
        str(row["L_ListingID"]): row
        for row in listings
    }

    # Step 3: Validate each recommendation using sold comps
    results = []

    for rec in recommendations:
        listing = listing_map[rec["listing_id"]]

        comps = validate_with_comps(
            city=listing["L_City"],
            sqft=int(listing["LM_Int2_3"]),
            price=int(listing["L_SystemPrice"]),
            conn=conn,
        )

        results.append({
            "listing_id": rec["listing_id"],
            "city": rec["city"],
            "price": rec["price"],
            "similarity_score": rec["score"],
            "comp_price": comps["comp_price"],
            "comp_count": comps["comp_count"],
            "delta_pct": comps["delta_pct"],
        })

    return results

if __name__ == "__main__":
    import argparse
    import os
    import mysql.connector

    parser = argparse.ArgumentParser(
        description="Recommend similar properties and validate prices."
    )

    parser.add_argument(
        "listing_id",
        help="Target property listing ID"
    )

    parser.add_argument(
        "--top-k",
        type=int,
        default=5,
        help="Number of recommendations (default: 5)"
    )

    args = parser.parse_args()

    conn = mysql.connector.connect(
        host=os.environ["MYSQL_HOST"],
        user=os.environ["MYSQL_USER"],
        password=os.environ["MYSQL_PASSWORD"],
        database=os.environ["MYSQL_DATABASE"],
    )

    try:
        results = recommend_with_comps(
            target_id=args.listing_id,
            conn=conn,
            top_k=args.top_k,
        )

        print(json.dumps(results, indent=2, default=str))

    finally:
        conn.close()