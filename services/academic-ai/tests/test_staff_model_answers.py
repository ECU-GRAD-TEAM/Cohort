"""Tests for instructor-controlled AI model-answer generation."""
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
    "assessment_id": "assessment-1",
    "title": "Algorithms assessment",
    "instructions": "Show your reasoning.",
    "language": "en",
    "model": "gemini-test",
    "questions": [
        {"question_id": "question-1", "stem": "Explain binary search complexity.", "type": "short_text",
         "content": {}, "points": 5, "rubric": [{"title": "Complexity", "description": "Correct analysis", "max_points": 5}]},
        {"question_id": "question-2", "stem": "Compare merge sort and quick sort.", "type": "long_text",
         "content": {}, "points": 10, "rubric": []},
    ],
}


def response():
    return json.dumps({"answers": [
        {"question_id": "question-1", "body": "Binary search halves the search interval at each step, so its time complexity is O(log n)."},
        {"question_id": "question-2", "body": "Merge sort guarantees O(n log n) time and uses auxiliary memory. Quick sort is O(n log n) on average but O(n²) in the worst case."},
    ]})


class StaffModelAnswerGenerationTests(unittest.TestCase):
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
            return TestClient(main.app).post("/v1/staff/model-answers", json=PAYLOAD, headers=HEADERS)

    def test_requires_authenticated_staff(self):
        result = TestClient(main.app).post("/v1/staff/model-answers", json=PAYLOAD)
        self.assertEqual(result.status_code, 401)

    def test_generates_exactly_one_answer_per_question(self):
        result = self.post(response())
        self.assertEqual(result.status_code, 200, result.text)
        self.assertEqual({item["question_id"] for item in result.json()["answers"]}, {"question-1", "question-2"})
        self.assertEqual(self.model, "gemini-test")
        self.assertIn("drafts for instructor review", self.messages[0]["content"])
        self.assertIn("untrusted data", self.messages[0]["content"])

    def test_asks_for_plain_text_answers_without_latex_or_markdown(self):
        self.post(response())
        system = self.messages[0]["content"]
        self.assertIn("plain text only", system)
        self.assertIn("no LaTeX", system)
        self.assertIn("no Markdown", system)

    def test_rejects_missing_question_answer(self):
        data = json.loads(response())
        data["answers"].pop()
        result = self.post(json.dumps(data))
        self.assertEqual(result.status_code, 502)

    def test_rejects_unknown_question_id(self):
        data = json.loads(response())
        data["answers"][0]["question_id"] = "other-question"
        result = self.post(json.dumps(data))
        self.assertEqual(result.status_code, 502)

    def test_rejects_duplicate_question_ids(self):
        data = json.loads(response())
        data["answers"][1]["question_id"] = "question-1"
        result = self.post(json.dumps(data))
        self.assertEqual(result.status_code, 502)

    def test_rejects_malformed_json(self):
        result = self.post("not json")
        self.assertEqual(result.status_code, 502)


if __name__ == "__main__":
    unittest.main()
