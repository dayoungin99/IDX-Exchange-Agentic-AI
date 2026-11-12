Week 7 — Hybrid Property Recommendation Engine

Overview

This project implements a hybrid real estate recommendation engine that identifies similar active property listings and validates their asking prices using recently sold comparable properties.

The recommendation engine combines structured property attributes with semantic similarity scores calculated from Gemini embeddings generated during Week 6.

The system returns the top five recommended properties, along with estimated property values based on recent sold comparables.

Features

* Hybrid similarity scoring using structured and semantic features.
* Top 5 property recommendations ranked by similarity.
* Reuse of cached Gemini embeddings from Week 6.
* Sold comparables validation using MySQL.
* Estimated property prices based on average sold price per square foot.
* Price difference calculations between asking prices and comparable-based estimates.
* OpenClaw Skill integration.

Hybrid Similarity Scoring

Each candidate property receives a similarity score combining structured similarity (60 points) and semantic similarity (40 points).

Structured Similarity — 60 Points

Feature	Maximum Points
Price similarity	20
Bedroom similarity	15
City match	15
Square footage similarity	10
Total	60

Price and square footage similarities are calculated using predefined difference thresholds.

Bedroom and city similarities are based on exact matches.

Semantic Similarity — 40 Points

Semantic similarity is calculated using cosine similarity between the target property’s embedding and each candidate property’s embedding.

The embeddings were previously generated using Google’s gemini-embedding-001 model during Week 6.

The recommendation engine loads these embeddings from the existing cache rather than generating new embeddings.

Recommendation Workflow

1. Receive a target property listing ID.
2. Load cached embeddings from Week 6.
3. Retrieve active property listings from MySQL.
4. Identify eligible candidate properties with cached embeddings.
5. Calculate hybrid similarity scores.
6. Rank candidate properties by similarity score.
7. Return the top five recommendations.
8. Validate each recommendation using recently sold comparable properties.

The target property itself is excluded from the recommendations.

Sold Comparables Validation

The system queries the california_sold MySQL table to find comparable sold properties.

Comparable properties must satisfy the following conditions:

* Same city as the recommended property.
* Residential property type.
* Living area between 80% and 120% of the recommended property’s square footage.
* Sold within the last six months.
* Positive closing price.

Price Estimation

The average sold price per square foot is calculated from qualifying comparable sales.

Estimated Property Price:

Average Sold Price per Sqft × Recommended Property Sqft

Price Difference (%):

((Asking Price - Estimated Price) / Estimated Price) × 100

A positive percentage indicates that the asking price is above the comparable-based estimate.

A negative percentage indicates that the asking price is below the comparable-based estimate.

If no qualifying comparable sales are available, the system reports that price validation is unavailable.

Project Structure

submission/
├── week-06-embedding-vector-search/
│   ├── embedding_search.py
│   └── embedding_cache.json
│
└── week-07-recommendation-engine/
    ├── recommendation_engine.py
    ├── SKILL.md
    └── README.md

Dependencies

* Python 3
* NumPy
* scikit-learn
* mysql-connector-python
* google-genai (required by the imported Week 6 module)
* MySQL database access
* Week 6 embedding cache

Database credentials are loaded through the existing Week 6 environment configuration.

How to Run

Navigate to the Week 7 directory:

cd submission/week-07-recommendation-engine

Run the recommendation engine using the Week 6 Python virtual environment:

../week-06-embedding-vector-search/.venv/bin/python recommendation_engine.py 1118422731

Replace 1118422731 with a valid listing ID that has a cached embedding.

The default number of recommendations is five.

To request a different number:

../week-06-embedding-vector-search/.venv/bin/python recommendation_engine.py 1118422731 --top-k 3

The script outputs recommendation results in JSON format.

Output

Each recommendation includes:

* listing_id: Recommended property’s listing ID.
* city: Property city.
* price: Asking price.
* similarity_score: Combined structured and semantic similarity score.
* comp_price: Estimated price based on sold comparables.
* comp_count: Number of qualifying sold comparables.
* delta_pct: Percentage difference between asking price and estimated price.

Testing

The recommendation engine was tested using listing ID 1118422731.

The integration test successfully returned five recommendations with hybrid similarity scores and sold comparable validation results.

The OpenClaw Skill’s Python script was also executed successfully from the command line.

The property-recommendation Skill was registered successfully in OpenClaw and displayed as ready.

End-to-end execution through an OpenClaw agent has not yet been verified.

Limitations

* Recommendations are limited to active listings with cached embeddings.
* The current embedding cache contains approximately 80 properties rather than the full active listing database.
* The system depends on the Week 6 embedding cache and database access.
* The target property must have a cached embedding.
* Sold comparable estimates do not account for every difference in property condition, amenities, or neighborhood.
* Estimates based on a small number of comparable sales may be less reliable.
* The system does not generate new embeddings during the recommendation workflow.

Security

Database credentials and API keys are stored outside the source code.

Sensitive environment files and database credentials should not be included in public repositories or submissions.