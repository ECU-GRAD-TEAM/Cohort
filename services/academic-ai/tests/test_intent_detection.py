import asyncio
import json

import pytest

from app.shared.intent_detection import (
    STAFF_INTENTS,
    STUDENT_INTENTS,
    _parse_plan,
    classify_request,
)


def test_parse_plan_accepts_valid_semantic_plan_and_bounds_budgets():
    parsed = _parse_plan(json.dumps({
        "intents": ["gpa", "grades", "gpa", "not_an_intent"],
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
    assert parsed["depth"] == "detailed"
    assert parsed["format"] == "table"
    assert parsed["output_tokens"] == 4096
    assert parsed["context_chars"] == 2000
    assert parsed["history_chars"] == 5000
    assert parsed["history_messages"] == 4


def test_parse_plan_rejects_mixed_role_intents_and_invalid_plan_values():
    parsed = _parse_plan(json.dumps({
        "intents": ["gpa", "roster"],
        "response_plan": {"depth": "verbose", "format": "xml", "output_tokens": True},
    }), "student")

    assert parsed["intents"] == []
    assert parsed["depth"] == "standard"
    assert parsed["format"] == "prose"
    assert parsed["output_tokens"] == 1024


def test_parse_plan_supports_fenced_json():
    parsed = _parse_plan(' ```json\n{"intents":["attendance"],"response_plan":{"depth":"concise"}}\n``` ', "student")
    assert parsed["intents"] == ["attendance"]
    assert parsed["depth"] == "concise"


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
    assert result["depth"] == "detailed"
    assert len(calls) == 1
    assert "never keyword matching" in calls[0][0]["content"].lower()
    assert calls[0][1]["content"] == "Can you help me understand this?"


def test_classify_request_rejects_unsupported_role():
    async def fake_model(_):
        raise AssertionError("model should not be called")

    with pytest.raises(ValueError):
        asyncio.run(classify_request("hello", "admin", fake_model))
