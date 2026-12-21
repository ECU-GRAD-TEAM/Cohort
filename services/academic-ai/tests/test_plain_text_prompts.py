"""The staff and student AI tools whose text the web shows as plain text must ask for plain text."""
import json
import os
import unittest
from unittest import mock

from fastapi.testclient import TestClient

import app.main as main
from tests import test_staff_frequent_questions as frequent
from tests import test_staff_performance_analysis as performance
from tests import test_staff_teaching_preparation as preparation
from tests import test_student_learning_feedback as feedback

CASES = [
    ("/v1/staff/frequent-questions", frequent.PAYLOAD, frequent.HEADERS, json.dumps(frequent.RESULT)),
    ("/v1/staff/performance-analysis", performance.PAYLOAD, performance.HEADERS, performance.output()),
    ("/v1/staff/teaching-preparation", preparation.PAYLOAD, preparation.HEADERS, json.dumps(preparation.RESULT)),
    ("/v1/student/learning-feedback", feedback.PAYLOAD, feedback.HEADERS, json.dumps(feedback.RESULT)),
]


class PlainTextPromptTests(unittest.TestCase):
    def setUp(self):
        env = mock.patch.dict(os.environ, {"COHORT_AI_INTERNAL_KEY": "test-internal-key", "GEMINI_API_KEY": "test-gemini-key"})
        env.start()
        self.addCleanup(env.stop)

    def test_each_prompt_asks_for_plain_text_without_latex_or_markdown(self):
        for path, payload, headers, output in CASES:
            with self.subTest(path=path):
                seen = {}

                async def fake_call(model, messages, plan=None):
                    seen["system"] = messages[0]["content"]
                    return output

                with mock.patch.object(main, "_call_gemini", fake_call):
                    response = TestClient(main.app).post(path, json=payload, headers=headers)
                self.assertEqual(response.status_code, 200, response.text)
                self.assertIn(main.PLAIN_TEXT_RULE, seen["system"])
                self.assertIn("no LaTeX", main.PLAIN_TEXT_RULE)
