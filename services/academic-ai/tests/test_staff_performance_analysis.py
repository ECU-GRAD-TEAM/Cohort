"""Tests for grounded teaching-staff performance analysis."""
import json
import os
import unittest
from unittest import mock

from fastapi.testclient import TestClient

import app.main as main

STAFF_ID = "8a15e42a-7b97-4470-9a06-042b785703e9"
HEADERS = {
    "x-cohort-internal-key": "test-internal-key",
    "x-cohort-staff-access-token": "teacher-jwt",
    "x-cohort-staff-id": STAFF_ID,
}
PAYLOAD = {
    "language": "en",
    "assessments": [{
        "assessment_id": "assessment-1",
        "title": "Algorithms quiz",
        "course_code": "CS301",
        "course_title": "Algorithms",
        "average_percentage": 54.5,
        "students_count": 24,
        "graded_submissions": 24,
        "questions": [
            {"stem": "Explain the time complexity of binary search.", "question_type": "short_text", "difficulty": "medium"},
            {"stem": "Compare merge sort and quick sort.", "question_type": "long_text", "difficulty": "hard"},
        ],
    }],
}


def output(assessment_id="assessment-1"):
    return json.dumps({
        "summary": "The published results indicate an area for additional guided practice.",
        "topic_insights": [{
            "topic": "Algorithm complexity",
            "assessment_ids": [assessment_id],
            "learning_gap": "Students may need more practice explaining complexity trade-offs.",
            "recommendation": "Use worked examples followed by short complexity comparison exercises.",
            "priority": "high",
        }],
        "limitations": [],
    })


class StaffPerformanceAnalysisTests(unittest.TestCase):
    def setUp(self):
        env = mock.patch.dict(os.environ, {
            "COHORT_AI_INTERNAL_KEY": "test-internal-key",
            "GEMINI_API_KEY": "test-gemini-key",
        })
        env.start()
        self.addCleanup(env.stop)

    def post(self, raw):
        async def fake_call(model, messages, plan=None):
            self.model = model
            self.messages = messages
            return raw

        with mock.patch.object(main, "_call_gemini", fake_call):
            return TestClient(main.app).post("/v1/staff/performance-analysis", json=PAYLOAD, headers=HEADERS)

    def test_requires_authenticated_staff_context(self):
        response = TestClient(main.app).post("/v1/staff/performance-analysis", json=PAYLOAD)
        self.assertEqual(response.status_code, 401)

    def test_returns_topic_insight_linked_to_supplied_assessment(self):
        response = self.post(output())
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(response.json()["topic_insights"][0]["assessment_ids"], ["assessment-1"])
        self.assertIn("ONLY at whole-assessment level", self.messages[0]["content"])
        self.assertIn("untrusted data", self.messages[0]["content"])

    def test_rejects_unknown_assessment_ids(self):
        response = self.post(output("assessment-not-assigned"))
        self.assertEqual(response.status_code, 502)

    def test_rejects_duplicate_topic_names(self):
        data = json.loads(output())
        data["topic_insights"].append({**data["topic_insights"][0], "topic": "algorithm complexity"})
        response = self.post(json.dumps(data))
        self.assertEqual(response.status_code, 502)

    def test_rejects_malformed_model_json(self):
        response = self.post("not json")
        self.assertEqual(response.status_code, 502)


if __name__ == "__main__":
    unittest.main()
