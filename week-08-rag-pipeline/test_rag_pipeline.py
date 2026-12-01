"""Offline tests for the RAG pipeline.

Uses a deterministic mock embedding and mock generator, so no Gemini API calls are made.
Run: python3 test_rag_pipeline.py
"""

import hashlib
import math
import re
import tempfile
from pathlib import Path

from rag_pipeline import (
    build_prompt,
    chunk_text,
    cosine_similarity,
    index_documents,
    load_cache,
    load_documents,
    rag_answer,
    retrieve,
)

DIM = 256


def mock_embedding(text):
    """Bag-of-words hashed into a fixed-size vector (stands in for a real embedding)."""
    vec = [0.0] * DIM

    for word in re.findall(r"[a-z0-9]+", text.lower()):
        vec[int(hashlib.md5(word.encode()).hexdigest(), 16) % DIM] += 1.0

    return vec


class CountingEmbed:
    def __init__(self):
        self.calls = 0

    def __call__(self, text):
        self.calls += 1
        return mock_embedding(text)


def test_chunk_text_overlap():
    text = "".join(str(i % 10) for i in range(1500))
    chunks = chunk_text(text, chunk_size=600, overlap=100)

    assert [len(c) for c in chunks] == [600, 600, 500]
    assert chunks[0][-100:] == chunks[1][:100]
    assert chunks[-1].endswith(text[-1])


def test_chunk_text_rejects_bad_overlap():
    for overlap in (-1, 600):
        try:
            chunk_text("abc", chunk_size=600, overlap=overlap)
        except ValueError:
            continue
        raise AssertionError(f"overlap={overlap} should raise ValueError")


def test_cosine_similarity():
    assert math.isclose(cosine_similarity([1, 0], [1, 0]), 1.0)
    assert math.isclose(cosine_similarity([1, 0], [0, 1]), 0.0)
    assert cosine_similarity([0, 0], [1, 1]) == 0.0


def test_load_documents_finds_knowledge_files():
    sources = {doc["source"] for doc in load_documents()}

    for expected in (
        "real_estate_primer.txt",
        "trestle_metadata.txt",
        "california_sold_schema.txt",
        "san_diego_market_summary.txt",
        "glossary_aliases.txt",
    ):
        assert expected in sources, f"missing {expected}"


def test_index_uses_cache_on_second_run():
    docs = [{"source": "a.txt", "text": "x" * 1300}, {"source": "b.txt", "text": "hello world"}]

    with tempfile.TemporaryDirectory() as tmp:
        cache_path = Path(tmp) / "cache.json"

        first = CountingEmbed()
        index = index_documents(docs, first, cache_path=cache_path)
        assert len(index) == 4
        assert first.calls == 3  # two of the three "x" chunks are identical text
        assert len(load_cache(cache_path)) == 3

        second = CountingEmbed()
        index_documents(docs, second, cache_path=cache_path)
        assert second.calls == 0, "second run should reuse the cache"


def _index_knowledge():
    with tempfile.TemporaryDirectory() as tmp:
        return index_documents(load_documents(), mock_embedding, cache_path=Path(tmp) / "c.json")


def test_retrieval_for_handbook_questions():
    index = _index_knowledge()

    expectations = {
        "What does DOM mean?": ("Days on Market",),
        "What columns are in california_sold?": ("ClosePrice", "ListingKey"),
        "What is a list-to-close ratio?": ("ClosePrice", "ListPrice"),
    }

    for question, required_terms in expectations.items():
        top = retrieve(question, index, mock_embedding, top_k=4)
        context = "\n".join(item["text"] for item in top)

        for term in required_terms:
            assert term in context, f"{question!r}: retrieved context lacks {term!r}"


def test_prompt_includes_sources_and_question():
    chunks = [{"source": "glossary_aliases.txt", "text": "DOM means Days on Market."}]
    prompt = build_prompt("What does DOM mean?", chunks)

    assert "Source: glossary_aliases.txt" in prompt
    assert "Question:\nWhat does DOM mean?" in prompt
    assert "ONLY the provided context" in prompt


def test_rag_answer_passes_prompt_to_generator():
    index = _index_knowledge()
    seen = {}

    def fake_generate(prompt):
        seen["prompt"] = prompt
        return "mock answer"

    assert rag_answer("What does DOM mean?", index, mock_embedding, fake_generate) == "mock answer"
    assert "Days on Market" in seen["prompt"]


if __name__ == "__main__":
    tests = [(name, fn) for name, fn in sorted(globals().items()) if name.startswith("test_")]
    failed = 0

    for name, fn in tests:
        try:
            fn()
            print(f"PASS  {name}")
        except AssertionError as e:
            failed += 1
            print(f"FAIL  {name}: {e}")

    print(f"\n{len(tests) - failed}/{len(tests)} tests passed")
    raise SystemExit(1 if failed else 0)
