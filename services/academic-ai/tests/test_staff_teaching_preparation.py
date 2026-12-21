"""Tests for instructor teaching-session preparation drafts."""
import json
import os
import unittest
from unittest import mock

from fastapi.testclient import TestClient

import app.main as main

STAFF_ID = "8a15e42a-7b97-4470-9a06-042b785703e9"
HEADERS = {"x-cohort-internal-key": "test-internal-key", "x-cohort-staff-access-token": "teacher-jwt", "x-cohort-staff-id": STAFF_ID}
PAYLOAD = {"sectionId": "section-1", "topic": "Database normalization", "durationMinutes": 60, "language": "en", "course": {"code": "DB101", "title": "Databases", "published_materials": [{"title": "Normalization slides"}]}}
RESULT = {"session_title": "Database normalization", "objectives": ["Explain first normal form"], "agenda": [{"minutes": 20, "activity": "Introduce normal forms"}, {"minutes": 20, "activity": "Analyze a sample schema"}, {"minutes": 20, "activity": "Discuss improvements"}], "activities": ["Small-group schema review"], "teaching_content": [{"type": "mini_lecture", "title": "First normal form", "content": "Explain atomic values and show how repeating groups are separated into rows."}, {"type": "worked_example", "title": "Normalize a sample table", "content": "Start with a table containing repeating course columns, identify the repeating group, and split it into a related table."}], "understanding_checks": ["Ask learners to identify a partial dependency"], "preparation_notes": [], "limitations": []}

class StaffTeachingPreparationTests(unittest.TestCase):
    def setUp(self):
        env = mock.patch.dict(os.environ, {"COHORT_AI_INTERNAL_KEY": "test-internal-key", "GEMINI_API_KEY": "test-gemini-key"})
        env.start(); self.addCleanup(env.stop)

    def test_requires_authenticated_staff(self):
        result = TestClient(main.app).post("/v1/staff/teaching-preparation", json=PAYLOAD)
        self.assertEqual(result.status_code, 401)

    def test_generates_structured_preparation_draft(self):
        async def fake_call(model, messages, plan=None):
            self.messages = messages
            return json.dumps(RESULT)
        with mock.patch.object(main, "_call_gemini", fake_call):
            result = TestClient(main.app).post("/v1/staff/teaching-preparation", json=PAYLOAD, headers=HEADERS)
        self.assertEqual(result.status_code, 200, result.text)
        self.assertEqual(len(result.json()["agenda"]), 3)
        self.assertEqual(len(result.json()["teaching_content"]), 2)
        self.assertIn("reusable teaching-content blocks", self.messages[0]["content"])
        self.assertIn("untrusted source data", self.messages[0]["content"])
        self.assertIn("not create or publish an assessment", self.messages[0]["content"])

    def test_prompt_names_every_key_of_the_required_json_shape(self):
        # Without the shape the model invented keys such as timeMinutes and title for agenda items.
        async def fake_call(model, messages, plan=None):
            self.messages = messages
            return json.dumps(RESULT)
        with mock.patch.object(main, "_call_gemini", fake_call):
            TestClient(main.app).post("/v1/staff/teaching-preparation", json=PAYLOAD, headers=HEADERS)
        system = self.messages[0]["content"]
        for key in ("session_title", "objectives", "agenda", "minutes", "activity", "activities", "teaching_content",
                    "type", "title", "content", "understanding_checks", "preparation_notes", "limitations"):
            self.assertIn(f'"{key}"', system)

    def test_retries_with_the_reason_when_the_reply_is_not_valid_json(self):
        replies = [json.dumps(RESULT)[:-40] + '"broken', json.dumps(RESULT)]
        seen = []
        async def fake_call(model, messages, plan=None):
            seen.append(messages)
            return replies[len(seen) - 1]
        with mock.patch.object(main, "_call_gemini", fake_call):
            result = TestClient(main.app).post("/v1/staff/teaching-preparation", json=PAYLOAD, headers=HEADERS)
        self.assertEqual(result.status_code, 200, result.text)
        self.assertEqual(len(seen), 2)
        self.assertIn("That reply was rejected", seen[1][-1]["content"])

    def test_gives_up_after_three_invalid_replies(self):
        calls = []
        async def fake_call(model, messages, plan=None):
            calls.append(1)
            return "{not json"
        with mock.patch.object(main, "_call_gemini", fake_call):
            result = TestClient(main.app).post("/v1/staff/teaching-preparation", json=PAYLOAD, headers=HEADERS)
        self.assertEqual(result.status_code, 502)
        self.assertEqual(len(calls), 3)

    def test_rejects_preparation_without_teaching_content_blocks(self):
        async def fake_call(model, messages, plan=None):
            result = dict(RESULT); result.pop("teaching_content")
            return json.dumps(result)
        with mock.patch.object(main, "_call_gemini", fake_call):
            result = TestClient(main.app).post("/v1/staff/teaching-preparation", json=PAYLOAD, headers=HEADERS)
        self.assertEqual(result.status_code, 502)

    def test_rejects_unknown_request_fields(self):
        payload = {**PAYLOAD, "publish": True}
        result = TestClient(main.app).post("/v1/staff/teaching-preparation", json=payload, headers=HEADERS)
        self.assertEqual(result.status_code, 422)

if __name__ == "__main__":
    unittest.main()
