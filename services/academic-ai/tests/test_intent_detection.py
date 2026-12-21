import asyncio
import json

import pytest

from app.shared.intent_detection import (
    STAFF_INTENTS,
    STUDENT_INTENTS,
    _parse_plan,
    classify_request,
)


def test_parse_plan_uses_fixed_complete_response_budgets_and_validates_intents():
    parsed = _parse_plan(json.dumps({
        "intents": ["gpa", "grades", "gpa"],
        "response_plan": {
            "depth": "detailed",
            "format": "table",
            "output_tokens": 9000,
            "context_chars": 1000,
            "history_chars": 5000,
            "history_messages": 4,
        },
    }), "student")

    assert parsed["intents"] == ["gpa", "grades"]
    assert parsed["depth"] == "standard"
    assert parsed["format"] == "prose"
    assert parsed["output_tokens"] == 8192
    assert parsed["context_chars"] == 40000
    assert parsed["history_chars"] == 12000
    assert parsed["history_messages"] == 1000


def test_parse_plan_fails_closed_for_mixed_role_or_unknown_intents():
    parsed = _parse_plan(json.dumps({
        "intents": ["gpa", "roster"],
        "response_plan": {"depth": "verbose", "format": "xml", "output_tokens": True},
    }), "student")

    assert parsed["intents"] == []
    assert parsed["depth"] == "standard"
    assert parsed["format"] == "prose"
    assert parsed["output_tokens"] == 8192


def test_parse_plan_ignores_adaptive_depth_and_supports_fenced_json():
    parsed = _parse_plan(' ```json\n{"intents":["attendance"],"response_plan":{"depth":"concise"}}\n``` ', "student")
    assert parsed["intents"] == ["attendance"]
    assert parsed["depth"] == "standard"


def test_role_intent_allowlists_are_explicit_and_disjoint():
    assert "gpa" in STUDENT_INTENTS
    assert "roster" not in STUDENT_INTENTS
    assert "roster" in STAFF_INTENTS
    assert "gpa" not in STAFF_INTENTS


def test_classify_request_delegates_semantic_decision_to_model():
    calls = []

    async def fake_model(messages):
        calls.append(messages)
        return json.dumps({
            "intents": ["assignments"],
            "response_plan": {
                "depth": "detailed",
                "format": "steps",
                "output_tokens": 1800,
                "context_chars": 12000,
                "history_chars": 4000,
                "history_messages": 6,
            },
        })

    result = asyncio.run(classify_request("Can you help me understand this?", "student", fake_model))

    assert result["intents"] == ["assignments"]
    assert result["depth"] == "standard"
    assert result["output_tokens"] == 8192
    assert len(calls) == 1
    assert "never keyword matching" in calls[0][0]["content"].lower()
    assert calls[0][1]["content"] == "Can you help me understand this?"


def test_classify_request_passes_verified_student_identity_as_trusted_system_context():
    calls = []

    async def fake_model(messages):
        calls.append(messages)
        return '{"intents":["gpa"]}'

    identity = "Official Cohort profile: institutional_id=STU-12345, full_name=Example Student"
    result = asyncio.run(classify_request("What is the GPA for my ID STU-12345?", "student", fake_model, identity_context=identity))

    assert result["intents"] == ["gpa"]
    assert identity in calls[0][0]["content"]
    assert "verified authenticated student identity" in calls[0][0]["content"].lower()
    assert calls[0][1]["content"] == "What is the GPA for my ID STU-12345?"
    assert "caller own record" in calls[0][0]["content"].lower()


def test_classify_request_rejects_unsupported_role():
    async def fake_model(_):
        raise AssertionError("model should not be called")

    with pytest.raises(ValueError):
        asyncio.run(classify_request("hello", "admin", fake_model))


def test_gpa_retrieval_ignores_planner_output_budget():
    from app.shared.intent_detection import _parse_plan

    parsed = _parse_plan(
        '{"intents":["gpa"],"response_plan":{"depth":"concise","format":"prose","output_tokens":128}}',
        "student",
    )
    assert parsed["output_tokens"] == 8192


def test_record_answers_use_fixed_complete_output_budget():
    from app.shared.intent_detection import _parse_plan

    parsed = _parse_plan(
        '{"intents":["attendance"],"response_plan":{"depth":"concise","format":"prose","output_tokens":128}}',
        "student",
    )
    assert parsed["output_tokens"] == 8192
