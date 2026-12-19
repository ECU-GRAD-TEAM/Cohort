"""Run the curated hallucination benchmark.

Input JSONL fields: question, answer, evidence, optional role/language/case_id.
The input must be curated and de-identified; this script does not read chat history.
"""
from __future__ import annotations

import argparse
import asyncio
import json
import os
from pathlib import Path

from dotenv import load_dotenv
from google import genai

from app.shared.hallucination_eval import EvaluationRecord, aggregate_results, evaluate_record


async def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("input", type=Path, help="Curated benchmark JSONL")
    parser.add_argument("--output", type=Path, default=Path("hallucination-results.json"))
    parser.add_argument("--model", default=os.getenv("AI_EVALUATOR_MODEL", "gemini-3.5-flash-lite"))
    args = parser.parse_args()

    load_dotenv()
    api_key = os.getenv("GEMINI_API_KEY")
    if not api_key:
        raise SystemExit("GEMINI_API_KEY is required.")
    client = genai.Client(api_key=api_key, http_options={"api_version": os.getenv("GEMINI_API_VERSION", "v1")})

    async def model_call(messages: list[dict]) -> str:
        result = await client.aio.models.generate_content(
            model=args.model,
            contents=messages[-1]["content"],
            config={"response_mime_type": "application/json"},
        )
        if not result.text:
            raise RuntimeError("Evaluator returned an empty response.")
        return result.text

    results = []
    try:
        for line_number, line in enumerate(args.input.read_text(encoding="utf-8").splitlines(), 1):
            if not line.strip() or line.lstrip().startswith("#"):
                continue
            try:
                item = json.loads(line)
                record = EvaluationRecord(
                    question=item["question"],
                    answer=item["answer"],
                    evidence=item["evidence"],
                    role=item.get("role", "student"),
                    language=item.get("language", "en"),
                    case_id=item.get("case_id"),
                )
            except (KeyError, TypeError, json.JSONDecodeError) as exc:
                raise ValueError(f"Invalid benchmark row at line {line_number}: {exc}") from exc
            results.append(await evaluate_record(record, model_call))
    finally:
        await client.aio.aclose()

    output = {"model": args.model, "summary": aggregate_results(results), "results": results}
    args.output.write_text(json.dumps(output, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(output["summary"], ensure_ascii=False, indent=2))


if __name__ == "__main__":
    asyncio.run(main())
