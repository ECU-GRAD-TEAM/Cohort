"""Tests for grounded, authenticated flashcard generation."""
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
NOTES = ("A database index is a data structure that improves the speed of data retrieval operations. "
         "Indexes can be created on one or more columns. They improve reads but add storage overhead "
         "and can slow writes because the index must be maintained. A primary key usually has a unique index. ") * 2


class StudyFlashcardTests(unittest.TestCase):
    def setUp(self):
        env = mock.patch.dict(os.environ, {
            "COHORT_AI_INTERNAL_KEY": "test-internal-key",
            "GEMINI_API_KEY": "test-gemini-key",
        })
        env.start()
        self.addCleanup(env.stop)

    def post(self, output, headers=None):
        async def fake_call(model, messages, plan=None):
            self.model = model
            self.messages = messages
            return output

        with mock.patch.object(main, "_call_gemini", fake_call):
            return TestClient(main.app).post(
                "/v1/study/flashcards",
                json={"title": "Database indexes", "source_text": NOTES, "count": 5, "language": "en"},
                headers=headers if headers is not None else HEADERS,
            )

    def valid_output(self):
        return json.dumps({"cards": [
            {"front": f"What is index concept {n}?", "back": f"An index concept explained using the supplied notes, item {n}."}
            for n in range(5)
        ]})

    def test_requires_private_service_and_student_context(self):
        response = self.post(self.valid_output(), headers={})
        self.assertEqual(response.status_code, 401)

    def test_returns_structured_flashcards_and_marks_notes_untrusted(self):
        response = self.post(self.valid_output())
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(len(response.json()["cards"]), 5)
        self.assertIn("untrusted source data", self.messages[0]["content"])
        self.assertIn(NOTES, self.messages[1]["content"])

    def test_rejects_duplicate_questions(self):
        output = json.dumps({"cards": [{"front": "Same question", "back": f"Answer {n}"} for n in range(5)]})
        self.assertEqual(self.post(output).status_code, 502)

    def test_rejects_malformed_model_output(self):
        self.assertEqual(self.post("not JSON").status_code, 502)

    def test_rejects_short_source_notes(self):
        response = TestClient(main.app).post(
            "/v1/study/flashcards",
            json={"title": "Short", "source_text": "too short", "count": 5},
            headers=HEADERS,
        )
        self.assertEqual(response.status_code, 422)


if __name__ == "__main__":
    unittest.main()
