"""The streaming chat route turns Gemini Interactions stream events into SSE text deltas."""
import json
import unittest
from unittest import mock

from fastapi.testclient import TestClient
from google.genai._interactions.types.error_event import ErrorEvent
from google.genai._interactions.types.interaction_created_event import InteractionCreatedEvent
from google.genai._interactions.types.step_delta import StepDelta

import app.main as main

STUDENT_ID = "8a15e42a-7b97-4470-9a06-042b785703e9"
HEADERS = {
    "x-cohort-internal-key": "test-internal-key",
    "x-cohort-student-access-token": "student-jwt",
    "x-cohort-student-id": STUDENT_ID,
}


def text_delta(index, text):
    return StepDelta.model_validate({"event_type": "step.delta", "index": index, "delta": {"type": "text", "text": text}})


def thought_delta(index):
    return StepDelta.model_validate({
        "event_type": "step.delta", "index": index,
        "delta": {"type": "thought_summary", "content": {"type": "text", "text": "private reasoning"}},
    })


class FakeClient:
    """Stands in for genai.Client; replays the given stream events."""

    def __init__(self, events):
        self.events = events
        self.aio = self
        self.interactions = self

    async def create(self, **kwargs):
        self.kwargs = kwargs

        async def stream():
            for event in self.events:
                yield event

        return stream()

    async def aclose(self):
        pass


class FlakyClient(FakeClient):
    """Replays one event list per create() call; a list holding an exception raises it instead."""

    def __init__(self, attempts):
        super().__init__([])
        self.attempts = list(attempts)
        self.calls = 0

    async def create(self, **kwargs):
        self.calls += 1
        events = self.attempts.pop(0)
        if isinstance(events, Exception):
            raise events
        self.events = events
        return await super().create(**kwargs)


def sse_events(body):
    return [json.loads(line[len("data: "):]) for line in body.splitlines() if line.startswith("data: ")]


class ChatStreamTests(unittest.TestCase):
    def test_generation_config_does_not_set_an_output_token_cap(self):
        with mock.patch.dict("os.environ", {"GEMINI_THINKING_LEVEL": "minimal", "GEMINI_MAX_OUTPUT_TOKENS": "64"}):
            config = main._generation_config()
        self.assertEqual(config, {"thinking_level": "minimal"})
        self.assertNotIn("max_output_tokens", config)

    def setUp(self):
        env = mock.patch.dict("os.environ", {"COHORT_AI_INTERNAL_KEY": "test-internal-key", "GEMINI_API_KEY": "test-gemini-key"})
        env.start()
        self.addCleanup(env.stop)

        async def no_retrieval_plan(_message, _role, _model, identity_context=None):
            return {
                "intents": [],
                "depth": "standard",
                "format": "prose",
                "output_tokens": 1024,
                "context_chars": 16000,
                "history_chars": 6000,
                "history_messages": 8,
            }

        planner = mock.patch.object(main, "_plan", no_retrieval_plan)
        planner.start()
        self.addCleanup(planner.stop)

    def stream(self, events):
        async def audit_identity(_model, _messages, answer, _plan):
            return answer

        async def own_profile(_intent, _token, _student_id):
            return ("Official Cohort profile: institutional_id=STU-12345, full_name=Example Student", ["student_profile"])

        with mock.patch.object(main.genai, "Client", lambda **_kwargs: FakeClient(events)), mock.patch.object(main, "_verify_and_cite_answer", audit_identity), mock.patch.object(main.record_retriever, "retrieve", own_profile):
            response = TestClient(main.app).post("/v1/chat/stream", json={"message": "What is my GPA?"}, headers=HEADERS)
        self.assertEqual(response.status_code, 200)
        return sse_events(response.text)

    def test_text_deltas_are_streamed_and_thoughts_are_not(self):
        events = self.stream([
            InteractionCreatedEvent.model_construct(event_type="interaction.created"),
            text_delta(0, "Your GPA "),
            thought_delta(1),
            text_delta(2, "is 3.50."),
        ])

        self.assertEqual([e["text"] for e in events if e["type"] == "delta"], ["Your GPA is 3.50."])
        self.assertEqual(events[-1]["type"], "done")
        self.assertNotIn("private reasoning", json.dumps(events))

    def test_a_stream_without_text_reports_an_error(self):
        events = self.stream([InteractionCreatedEvent.model_construct(event_type="interaction.created"), thought_delta(0)])

        self.assertEqual(events[-1], {"type": "error", "message": "The assistant could not complete the request."})


    def test_grounding_audit_receives_context_and_returns_corrected_answer(self):
        async def fake_call(_model, messages, _plan):
            self.assertIn("FACTUAL GROUNDING AND CITATION REQUIREMENTS", messages[0]["content"])
            self.assertIn("[SOURCE 1]", messages[0]["content"])
            self.assertIn("draft answer", messages[1]["content"])
            return "The deadline is 20 September 2026. [SOURCE 1]"

        messages = [{"role": "system", "content": "Evidence: [SOURCE 1] official deadline is 20 September 2026."}]
        with mock.patch.object(main, "_call_gemini", fake_call):
            result = __import__("asyncio").run(main._verify_and_cite_answer(
                "test-model", messages, "draft answer", {"depth": "standard", "format": "prose"}
            ))
        self.assertIn("[SOURCE 1]", result)

    def test_a_gemini_error_event_reports_an_error(self):
        events = self.stream([text_delta(0, "Partial"), ErrorEvent.model_validate({"event_type": "error", "error": {"message": "quota"}})])

        self.assertEqual(events[-1]["type"], "error")
        self.assertNotIn("done", [e["type"] for e in events])



class StreamRetryTests(unittest.TestCase):
    """A failed Gemini stream is retried while nothing has been sent; a partial answer is never repeated."""

    def run_stream(self, client):
        async def collect():
            return [item async for item in main._stream_answer("test-model", [{"role": "system", "content": "s"}, {"role": "user", "content": "q"}], {})]

        with mock.patch.dict("os.environ", {"GEMINI_API_KEY": "test-gemini-key"}), mock.patch.object(main.genai, "Client", lambda **_kwargs: client):
            return __import__("asyncio").run(collect())

    def test_an_error_before_any_text_is_retried(self):
        client = FlakyClient([
            [ErrorEvent.model_validate({"event_type": "error", "error": {"message": "overloaded"}})],
            [text_delta(0, "Your attendance "), text_delta(1, "is 90.9%.")],
        ])
        items = self.run_stream(client)
        self.assertEqual("".join(i["text"] for i in items), "Your attendance is 90.9%.")
        self.assertEqual(client.calls, 2)

    def test_a_failed_request_is_retried(self):
        client = FlakyClient([RuntimeError("503 UNAVAILABLE"), [text_delta(0, "Answer.")]])
        self.assertEqual([i["text"] for i in self.run_stream(client)], ["Answer."])

    def test_retries_stop_after_the_last_attempt(self):
        error = ErrorEvent.model_validate({"event_type": "error", "error": {"message": "overloaded"}})
        client = FlakyClient([[error]] * main.STREAM_ATTEMPTS)
        with self.assertRaises(RuntimeError):
            self.run_stream(client)
        self.assertEqual(client.calls, main.STREAM_ATTEMPTS)

    def test_an_error_after_text_is_not_retried(self):
        client = FlakyClient([
            [text_delta(0, "Partial"), ErrorEvent.model_validate({"event_type": "error", "error": {"message": "quota"}})],
            [text_delta(0, "Should not be used")],
        ])
        with self.assertRaises(RuntimeError):
            self.run_stream(client)
        self.assertEqual(client.calls, 1)


if __name__ == "__main__":
    unittest.main()
