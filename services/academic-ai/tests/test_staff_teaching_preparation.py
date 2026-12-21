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
RESULT = {"session_title": "Database normalization", "objectives": ["Explain first normal form"], "agenda": [{"minutes": 20, "activity": "Introduce normal forms"}, {"minutes": 20, "activity": "Analyze a sample schema"}, {"minutes": 20, "activity": "Discuss improvements"}], "activities": ["Small-group schema review"], "understanding_checks": ["Ask learners to identify a partial dependency"], "preparation_notes": [], "limitations": []}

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
        self.assertIn("untrusted source data", self.messages[0]["content"])
        self.assertIn("not create or publish an assessment", self.messages[0]["content"])

    def test_rejects_unknown_request_fields(self):
        payload = {**PAYLOAD, "publish": True}
        result = TestClient(main.app).post("/v1/staff/teaching-preparation", json=payload, headers=HEADERS)
        self.assertEqual(result.status_code, 422)

if __name__ == "__main__":
    unittest.main()
