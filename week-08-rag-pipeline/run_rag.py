import argparse

from rag_pipeline import (
    load_documents,
    index_documents,
    rag_answer,
    gemini_embedding,
    gemini_generate,
)


def main():
    parser = argparse.ArgumentParser(description="Real Estate RAG Assistant")
    parser.add_argument("question", help="Real estate question")
    args = parser.parse_args()

    docs = load_documents()

    if not docs:
        raise RuntimeError("No knowledge documents found.")

    # The first run embeds every chunk once; later runs reuse embedding_cache.json.
    index = index_documents(docs, gemini_embedding)

    answer = rag_answer(
        args.question,
        index,
        gemini_embedding,
        gemini_generate,
    )

    print(answer)


if __name__ == "__main__":
    main()
