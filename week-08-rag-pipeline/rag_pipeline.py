import hashlib
import json
import math
import os
from pathlib import Path

# All paths are relative to this file, so the pipeline works from any directory
# (for example when OpenClaw runs it from its own workspace).
BASE_DIR = Path(__file__).resolve().parent
KNOWLEDGE_DIR = BASE_DIR / "knowledge"
CACHE_PATH = BASE_DIR / "embedding_cache.json"
ENV_PATH = Path.home() / ".openclaw" / ".env"

# Save the embedding cache after this many new embeddings, so progress survives
# an API error or rate limit without rewriting the whole file for every chunk.
SAVE_EVERY = 25


# ---------------------------------------------------------------------------
# 1. Chunk documents
# ---------------------------------------------------------------------------

def chunk_text(text, chunk_size=600, overlap=100):
    if chunk_size <= 0:
        raise ValueError("chunk_size must be positive")

    if overlap < 0 or overlap >= chunk_size:
        raise ValueError("overlap must be between 0 and chunk_size")

    chunks = []
    step = chunk_size - overlap

    for start in range(0, len(text), step):
        chunk = text[start:start + chunk_size]

        if chunk:
            chunks.append(chunk)

        if start + chunk_size >= len(text):
            break

    return chunks


def load_documents(knowledge_dir=KNOWLEDGE_DIR):
    docs = []

    for path in sorted(Path(knowledge_dir).glob("*.txt")):
        text = path.read_text(encoding="utf-8").strip()

        if text:
            docs.append({
                "source": path.name,
                "text": text,
            })

    return docs


# ---------------------------------------------------------------------------
# 2. Embedding cache
# ---------------------------------------------------------------------------

def load_cache(cache_path=CACHE_PATH):
    path = Path(cache_path)

    if path.exists():
        return json.loads(path.read_text(encoding="utf-8"))

    return {}


def save_cache(cache, cache_path=CACHE_PATH):
    Path(cache_path).write_text(json.dumps(cache), encoding="utf-8")


def cache_key(text):
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def cached_embedding(text, embed_fn, cache):
    """Return the cached embedding for text, calling embed_fn only on a cache miss.

    `cache` is an in-memory dict (see load_cache); the caller saves it.
    Returns (embedding, was_new).
    """
    key = cache_key(text)

    if key in cache:
        return cache[key], False

    embedding = list(embed_fn(text))
    cache[key] = embedding

    return embedding, True


# ---------------------------------------------------------------------------
# 3. Index documents
# ---------------------------------------------------------------------------

def index_documents(docs, embed_fn, cache_path=CACHE_PATH):
    # Load the cache once (not once per chunk) and save it in batches.
    cache = load_cache(cache_path)
    index = []
    new_count = 0

    try:
        for doc in docs:
            for chunk_id, chunk in enumerate(chunk_text(doc["text"])):
                embedding, was_new = cached_embedding(chunk, embed_fn, cache)

                if was_new:
                    new_count += 1

                    if new_count % SAVE_EVERY == 0:
                        save_cache(cache, cache_path)

                index.append({
                    "source": doc["source"],
                    "chunk_id": chunk_id,
                    "text": chunk,
                    "embedding": embedding,
                })
    finally:
        if new_count:
            save_cache(cache, cache_path)

    return index


# ---------------------------------------------------------------------------
# 4. Retrieve relevant chunks
# ---------------------------------------------------------------------------

def cosine_similarity(a, b):
    if len(a) != len(b):
        raise ValueError("Embedding dimensions must match")

    dot_product = sum(x * y for x, y in zip(a, b))

    norm_a = math.sqrt(sum(x * x for x in a))
    norm_b = math.sqrt(sum(y * y for y in b))

    if norm_a == 0 or norm_b == 0:
        return 0.0

    return dot_product / (norm_a * norm_b)


def retrieve(query, index, embed_fn, top_k=4):
    query_embedding = embed_fn(query)

    results = []

    for item in index:
        score = cosine_similarity(query_embedding, item["embedding"])

        results.append({
            "source": item["source"],
            "chunk_id": item["chunk_id"],
            "text": item["text"],
            "score": score,
        })

    results.sort(key=lambda item: item["score"], reverse=True)

    return results[:top_k]


# ---------------------------------------------------------------------------
# 5. Generate a grounded answer
# ---------------------------------------------------------------------------

def build_prompt(query, retrieved_chunks):
    context = "\n\n".join(
        f"Source: {item['source']}\n"
        f"Content: {item['text']}"
        for item in retrieved_chunks
    )

    return f"""
You are a real estate knowledge assistant.

Answer the user's question using ONLY the provided context.
Do not use outside knowledge or make up information.

If the context does not contain enough information,
say that you cannot answer based on the available documents.

Include the source document names in your answer.

Context:
{context}

Question:
{query}

Answer:
"""


def rag_answer(query, index, embed_fn, generate_fn, top_k=4):
    retrieved_chunks = retrieve(query, index, embed_fn, top_k)

    if not retrieved_chunks:
        return "I couldn't find relevant information in the documents."

    return generate_fn(build_prompt(query, retrieved_chunks))


# ---------------------------------------------------------------------------
# Gemini integration
# ---------------------------------------------------------------------------

def load_gemini_api_key():
    """Read GEMINI_API_KEY from the environment, falling back to ~/.openclaw/.env."""
    if os.getenv("GEMINI_API_KEY"):
        return os.environ["GEMINI_API_KEY"]

    if ENV_PATH.exists():
        for line in ENV_PATH.read_text().splitlines():
            line = line.strip()

            if not line or line.startswith("#") or "=" not in line:
                continue

            key, value = line.split("=", 1)

            if key.strip() == "GEMINI_API_KEY":
                os.environ["GEMINI_API_KEY"] = value.strip().strip('"').strip("'")
                return os.environ["GEMINI_API_KEY"]

    raise RuntimeError("GEMINI_API_KEY is not set (checked environment and ~/.openclaw/.env)")


_gemini_client = None


def get_gemini_client():
    # Imported here so the core pipeline (and its tests) work without google-genai installed.
    global _gemini_client

    if _gemini_client is None:
        from google import genai

        _gemini_client = genai.Client(api_key=load_gemini_api_key())

    return _gemini_client


def gemini_embedding(text):
    response = get_gemini_client().models.embed_content(
        model="gemini-embedding-001",
        contents=text,
    )

    return response.embeddings[0].values


def gemini_generate(prompt):
    response = get_gemini_client().models.generate_content(
        model="gemini-2.5-flash",
        contents=prompt,
    )

    return response.text
