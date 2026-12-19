import asyncio
import json

import pytest

from app.shared.hallucination_eval import (
    EvaluationRecord,
    aggregate_results,
    evaluate_record,
    parse_evaluation,
)


def test_parse_evaluation_validates_labels_and_skips_invalid_claims():
    parsed = parse_evaluation(json.dumps({"claims": [
        {"claim": "GPA is 3.2", "label": "supported", "evidence_quote": "GPA: 3.2"},
        {"claim": "Ranked fifth", "label": "unsupported"},
        {"claim": "Bad", "label": "invented"},
        None,
    ]}))
    assert [item["label"] for item in parsed["claims"]] == ["supported", "unsupported"]


def test_parse_evaluation_accepts_fenced_json():
    parsed = parse_evaluation('```json\n{"claims":[]}\n```')
    assert parsed["claims"] == []


def test_parse_evaluation_rejects_malformed_shape():
    with pytest.raises(ValueError):
        parse_evaluation('{"items":[]}')


def test_aggregate_uses_micro_averages_and_separates_not_verifiable():
    result = aggregate_results([
        {"claim_count": 2, "supported_claims": 1, "unsupported_claims": 1,
         "contradicted_claims": 0, "not_verifiable_claims": 0, "answer_hallucinated": True},
        {"claim_count": 2, "supported_claims": 1, "unsupported_claims": 0,
         "contradicted_claims": 0, "not_verifiable_claims": 1, "answer_hallucinated": False},
    ])
    assert result["claim_hallucination_rate"] == 0.25
    assert result["answer_hallucination_rate"] == 0.5
    assert result["evidence_coverage"] == 0.5


def test_evaluate_record_returns_claim_level_and_answer_level_metrics():
    async def fake_model(_):
        return json.dumps({"claims": [
            {"claim": "GPA is 3.2", "label": "supported", "evidence_quote": "GPA 3.2"},
            {"claim": "Rank is fifth", "label": "contradicted", "evidence_quote": "Rank is sixth"},
        ]})

    record = EvaluationRecord("What is my GPA?", "GPA 3.2; rank fifth.",
                              "GPA 3.2. Rank is sixth.", case_id="case-1")
    result = asyncio.run(evaluate_record(record, fake_model))
    assert result["claim_hallucination_rate"] == 0.5
    assert result["answer_hallucinated"] is True
    assert result["case_id"] == "case-1"
