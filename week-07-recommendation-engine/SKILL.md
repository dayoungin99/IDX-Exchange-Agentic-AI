---
name: property-recommendation
description: Recommend the top 5 similar active real estate properties using hybrid similarity scoring and validate their asking prices against recent sold comparables.
---

# Property Recommendation

Overview

This skill recommends similar active real estate properties based on a target listing ID.

It combines structured property attributes with Gemini-generated semantic embeddings and validates recommended listing prices using recent sold comparables from MySQL.

When to Use

Use this skill when the user asks to:

* Find properties similar to a specific listing.
* Recommend alternative properties based on a listing ID.
* Compare asking prices with recent sold properties.
* Evaluate whether recommended properties are priced above or below comparable sales.

Recommendation Method

The recommendation engine uses a hybrid similarity score with a maximum of 100 points.

Structured Similarity — 60 Points

* Price similarity: 20 points
* Bedroom similarity: 15 points
* City match: 15 points
* Square footage similarity: 10 points

Semantic Similarity — 40 Points

Semantic similarity is calculated using cosine similarity between previously generated property embeddings.

The embeddings were generated using the gemini-embedding-001 model during Week 6 and are loaded from the existing embedding cache.

The recommendation workflow does not generate new embeddings.

Sold Comps Validation

For each recommended property, retrieve comparable sold properties from the california_sold MySQL table using these conditions:

* Same city
* Residential property type
* Living area between 80% and 120% of the recommended property’s square footage
* Sold within the last six months
* Valid positive closing price

Calculate:

1. Average sold price per square foot.
2. Estimated property price based on the recommended property’s square footage.
3. Percentage difference between the asking price and estimated price.

If no comparable sales are available, report that price validation is unavailable.

Execution

Python script:

scripts/recommendation_engine.py

Main function:

recommend_with_comps(target_id, conn, top_k=5)

The function requires a target listing ID and an active MySQL connection.

Output

Return up to five recommended properties, sorted by descending similarity score.

For each property, include:

* Listing ID
* City
* Asking price
* Similarity score
* Number of comparable sold properties
* Estimated price based on sold comparables
* Percentage difference between asking price and estimated price

Dependencies

* Python
* NumPy
* scikit-learn
* mysql-connector-python
* Week 6 embedding_search.py
* Week 6 embedding_cache.json
* MySQL credentials stored in ~/.openclaw/.env

Limitations

* Recommendations are restricted to active listings with cached embeddings.
* The current embedding cache contains approximately 80 properties, not the entire active listing database.
* The skill depends on the local Week 6 project directory.
* Sold comps estimates do not account for every difference in property condition, amenities, or location.
* Estimates based on very few comparable sales may be unreliable.