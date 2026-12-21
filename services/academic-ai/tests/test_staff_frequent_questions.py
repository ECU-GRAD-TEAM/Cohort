"""Tests for instructor-scoped recurring student question analysis."""
import json
import os
import unittest
from unittest import mock
from fastapi.testclient import TestClient
import app.main as main

STAFF_ID = "8a15e42a-7b97-4470-9a06-042b785703e9"
HEADERS = {"x-cohort-internal-key": "test-internal-key", "x-cohort-staff-access-token": "teacher-jwt", "x-cohort-staff-id": STAFF_ID}
PAYLOAD = {"language": "en", "messages": [{"id": "00000000-0000-4000-8000-000000000001", "text": "How do I normalize this table?", "course": "DB101 - Databases"}, {"id": "00000000-0000-4000-8000-000000000002", "text": "What is the difference between 2NF and 3NF?", "course": "DB101 - Databases"}]}
RESULT = {"summary": "Students repeatedly ask about normalization.", "clusters": [{"topic": "Normalization", "summary": "Questions focus on normal forms.", "message_ids": ["00000000-0000-4000-8000-000000000001", "00000000-0000-4000-8000-000000000002"], "recommended_response": "Explain the purpose of each normal form.", "teaching_follow_up": "Work through a sample schema in class."}], "limitations": []}

class StaffFrequentQuestionTests(unittest.TestCase):
    def setUp(self):
        env = mock.patch.dict(os.environ, {"COHORT_AI_INTERNAL_KEY": "test-internal-key", "GEMINI_API_KEY": "test-gemini-key"})
        env.start(); self.addCleanup(env.stop)

    def test_requires_authenticated_staff(self):
        response = TestClient(main.app).post("/v1/staff/frequent-questions", json=PAYLOAD)
        self.assertEqual(response.status_code, 401)

    def test_returns_only_validated_message_groups(self):
        async def fake_call(model, messages, plan=None):
            self.messages = messages
            return json.dumps(RESULT)
        with mock.patch.object(main, "_call_gemini", fake_call):
            response = TestClient(main.app).post("/v1/staff/frequent-questions", json=PAYLOAD, headers=HEADERS)
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(response.json()["clusters"][0]["message_ids"], ["00000000-0000-4000-8000-000000000001", "00000000-0000-4000-8000-000000000002"])
        self.assertIn("anonymized student questions", self.messages[0]["content"])

    def test_rejects_unknown_evidence_message_ids(self):
        result = {**RESULT, "clusters": [{**RESULT["clusters"][0], "message_ids": ["00000000-0000-4000-8000-000000000001", "00000000-0000-4000-8000-000000000099"]}]}
        async def fake_call(model, messages, plan=None): return json.dumps(result)
        with mock.patch.object(main, "_call_gemini", fake_call):
            response = TestClient(main.app).post("/v1/staff/frequent-questions", json=PAYLOAD, headers=HEADERS)
        self.assertEqual(response.status_code, 502)

    def test_prompt_gives_the_exact_json_shape(self):
        seen = {}
        async def fake_call(model, messages, plan=None):
            seen["system"] = messages[0]["content"]
            return json.dumps(RESULT)
        with mock.patch.object(main, "_call_gemini", fake_call):
            TestClient(main.app).post("/v1/staff/frequent-questions", json=PAYLOAD, headers=HEADERS)
        self.assertIn('"limitations": [string]', seen["system"])
        self.assertIn('"message_ids": [string]', seen["system"])

    def test_retries_with_the_reason_when_limitations_is_not_a_list(self):
        replies = [json.dumps({**RESULT, "limitations": "Only two questions were supplied."}), json.dumps(RESULT)]
        seen = []
        async def fake_call(model, messages, plan=None):
            seen.append(messages)
            return replies[len(seen) - 1]
        with mock.patch.object(main, "_call_gemini", fake_call):
            response = TestClient(main.app).post("/v1/staff/frequent-questions", json=PAYLOAD, headers=HEADERS)
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(len(seen), 2)
        self.assertIn("That reply was rejected", seen[1][-1]["content"])
        self.assertIn("limitations", seen[1][-1]["content"])

    def test_gives_up_after_three_invalid_replies(self):
        calls = []
        async def fake_call(model, messages, plan=None):
            calls.append(1)
            return "not json"
        with mock.patch.object(main, "_call_gemini", fake_call):
            response = TestClient(main.app).post("/v1/staff/frequent-questions", json=PAYLOAD, headers=HEADERS)
        self.assertEqual(response.status_code, 502)
        self.assertEqual(len(calls), 3)

if __name__ == "__main__":
    unittest.main()
