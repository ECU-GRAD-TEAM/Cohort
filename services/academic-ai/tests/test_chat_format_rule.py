"""The web renders chat answers with basic Markdown only, so both chat assistants must avoid LaTeX and quotes."""
import os
import unittest
from unittest import mock

from fastapi.testclient import TestClient

import app.main as main

STAFF_HEADERS = {
    "x-cohort-internal-key": "test-internal-key",
    "x-cohort-staff-access-token": "teacher-jwt",
    "x-cohort-staff-id": "6726e51f-c888-4b0b-8782-25c5fc303750",
}
STUDENT_HEADERS = {
    "x-cohort-internal-key": "test-internal-key",
    "x-cohort-student-access-token": "student-jwt",
    "x-cohort-student-id": "8a15e42a-7b97-4470-9a06-042b785703e9",
}


class ChatFormatRuleTests(unittest.TestCase):
    def setUp(self):
        env = mock.patch.dict(os.environ, {"COHORT_AI_INTERNAL_KEY": "test-internal-key", "GEMINI_API_KEY": "test-gemini-key"})
        env.start()
        self.addCleanup(env.stop)

        async def no_retrieval_plan(_message, _role, _model, identity_context=None):
            return {"intents": [], "depth": "standard", "format": "prose", "output_tokens": 1024,
                    "context_chars": 16000, "history_chars": 6000, "history_messages": 8}

        async def nothing(*_args, **_kwargs):
            return ("", [])

        async def keep(_model, _messages, answer, _plan):
            return answer

        for patch in (
            mock.patch.object(main, "_plan", no_retrieval_plan),
            mock.patch.object(main, "_verify_and_cite_answer", keep),
            mock.patch.object(main.record_retriever, "retrieve", nothing),
            mock.patch.object(main.staff_record_retriever, "retrieve", nothing),
            mock.patch.object(main.document_retriever, "retrieve", nothing),
        ):
            patch.start()
            self.addCleanup(patch.stop)

    def system_prompt(self, path, headers):
        seen = {}

        async def fake_call(_model, messages, _plan=None):
            seen["system"] = messages[0]["content"]
            return "Speedup S = 1 / ((1 − P) + P / N)."

        with mock.patch.object(main, "_call_gemini", fake_call):
            response = TestClient(main.app).post(path, json={"message": "Explain Amdahl's law."}, headers=headers)
        self.assertEqual(response.status_code, 200, response.text)
        return seen["system"]

    def test_staff_and_student_chat_ask_for_unicode_formulas_without_latex_or_quotes(self):
        for path, headers in (("/v1/staff/chat", STAFF_HEADERS), ("/v1/chat", STUDENT_HEADERS)):
            with self.subTest(path=path):
                self.assertIn(main.CHAT_FORMAT_RULE, self.system_prompt(path, headers))
        self.assertIn("Never LaTeX", main.CHAT_FORMAT_RULE)
        self.assertIn("block quotes", main.CHAT_FORMAT_RULE)


if __name__ == "__main__":
    unittest.main()
