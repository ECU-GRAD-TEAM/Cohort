"""Grounded student practice-quiz generation tests."""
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
NOTES = ("A database transaction groups operations into one logical unit. Atomicity means all operations "
         "succeed or none do. Consistency preserves database constraints. Isolation controls concurrent "
         "transactions. Durability means committed changes survive failures. ") * 2


class PracticeQuizTests(unittest.TestCase):
    def setUp(self):
        env = mock.patch.dict(os.environ, {
            "COHORT_AI_INTERNAL_KEY": "test-internal-key",
            "GEMINI_API_KEY": "test-gemini-key",
        })
        env.start()
        self.addCleanup(env.stop)

    def output(self):
        return json.dumps({"questions": [
            {"question": f"Which database concept is represented by property {n}?",
             "options": [f"Correct concept {n}", f"Wrong choice A {n}", f"Wrong choice B {n}", f"Wrong choice C {n}"],
             "correct_index": 0,
             "explanation": f"The supplied notes explain concept {n}."}
            for n in range(5)
        ]})

    def post(self, output=None, headers=None):
        async def fake_call(model, messages, plan=None):
            self.messages = messages
            return output if output is not None else self.output()

        with mock.patch.object(main, "_call_gemini", fake_call):
            return TestClient(main.app).post(
                "/v1/study/practice-quiz",
                json={"title": "Database transactions", "source_text": NOTES, "count": 5, "language": "en"},
                headers=headers if headers is not None else HEADERS,
            )

    def test_requires_authenticated_private_student_context(self):
        self.assertEqual(self.post(headers={}).status_code, 401)

    def test_generates_structured_quiz_from_untrusted_notes(self):
        response = self.post()
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(len(response.json()["questions"]), 5)
        self.assertEqual(len(response.json()["questions"][0]["options"]), 4)
        self.assertIn("untrusted", self.messages[0]["content"].lower())
        self.assertIn(NOTES, self.messages[1]["content"])

    def test_rejects_duplicate_questions(self):
        payload = json.loads(self.output())
        for question in payload["questions"]:
            question["question"] = "Repeated question"
        self.assertEqual(self.post(json.dumps(payload)).status_code, 502)

    def test_rejects_duplicate_options(self):
        payload = json.loads(self.output())
        payload["questions"][0]["options"][1] = payload["questions"][0]["options"][0]
        self.assertEqual(self.post(json.dumps(payload)).status_code, 502)

    def test_rejects_invalid_answer_key(self):
        payload = json.loads(self.output())
        payload["questions"][0]["correct_index"] = 4
        self.assertEqual(self.post(json.dumps(payload)).status_code, 502)

    def test_rejects_malformed_model_output(self):
        self.assertEqual(self.post("not JSON").status_code, 502)

    def test_rejects_insufficient_source(self):
        response = TestClient(main.app).post(
            "/v1/study/practice-quiz",
            json={"title": "Short", "source_text": "too short", "count": 5},
            headers=HEADERS,
        )
        self.assertEqual(response.status_code, 422)


if __name__ == "__main__":
    unittest.main()
