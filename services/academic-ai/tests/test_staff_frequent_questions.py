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

if __name__ == "__main__":
    unittest.main()
