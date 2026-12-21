"""Authenticated, source-grounded study summary and concept explanation tests."""
import json
import os
import unittest
from unittest import mock

from fastapi.testclient import TestClient

import app.main as main

STUDENT_ID = "8a15e42a-7b97-4470-9a06-042b785703e9"
HEADERS = {
    "x-cohort-internal-key": "test-internal-key",
    "x-cohort-student-access-token": "student-jwt",
    "x-cohort-student-id": STUDENT_ID,
}
NOTES = ("Database indexes improve read performance by helping locate rows. They require storage "
         "and can slow writes because index entries must be maintained. A composite index covers "
         "multiple columns and column order affects which queries can use it. ") * 2


class StudyNotesTests(unittest.TestCase):
    def setUp(self):
        env = mock.patch.dict(os.environ, {
            "COHORT_AI_INTERNAL_KEY": "test-internal-key",
            "GEMINI_API_KEY": "test-gemini-key",
        })
        env.start()
        self.addCleanup(env.stop)

    def post(self, task, output, headers=None, question=None):
        async def fake_call(model, messages, plan=None):
            self.messages = messages
            return output

        with mock.patch.object(main, "_call_gemini", fake_call):
            return TestClient(main.app).post(
                "/v1/study/notes",
                json={"task": task, "source_text": NOTES, "question": question, "language": "en"},
                headers=headers if headers is not None else HEADERS,
            )

    def test_requires_authenticated_student_context(self):
        response = self.post("summary", json.dumps({"summary": "x" * 100, "key_points": ["a", "b", "c"], "terms": []}), headers={})
        self.assertEqual(response.status_code, 401)

    def test_generates_grounded_structured_summary(self):
        output = json.dumps({"summary": "A faithful summary of the supplied database index notes. " * 3,
                             "key_points": ["Indexes help reads.", "They require storage.", "They can slow writes."],
                             "terms": [{"term": "Composite index", "definition": "An index over multiple columns."}]})
        response = self.post("summary", output)
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(len(response.json()["key_points"]), 3)
        self.assertIn("untrusted", self.messages[0]["content"].lower())
        self.assertIn(NOTES, self.messages[1]["content"])

    def test_generates_concept_explanation_and_example(self):
        output = json.dumps({"explanation": "A composite index stores references using multiple columns. " * 3,
                             "example": "An index on course_id and created_at.", "quick_check": "Why does column order matter?"})
        response = self.post("explain", output, question="Composite indexes")
        self.assertEqual(response.status_code, 200, response.text)
        self.assertIn("composite indexes", self.messages[1]["content"].lower())

    def test_rejects_incomplete_summary(self):
        output = json.dumps({"summary": "A summary " * 15, "key_points": ["Only one"], "terms": []})
        self.assertEqual(self.post("summary", output).status_code, 502)

    def test_rejects_incomplete_explanation(self):
        output = json.dumps({"explanation": "An explanation " * 10, "example": "Example", "quick_check": None})
        self.assertEqual(self.post("explain", output, question="Index").status_code, 502)

    def test_rejects_short_source(self):
        response = TestClient(main.app).post(
            "/v1/study/notes", json={"task": "summary", "source_text": "too short"}, headers=HEADERS,
        )
        self.assertEqual(response.status_code, 422)


if __name__ == "__main__":
    unittest.main()
