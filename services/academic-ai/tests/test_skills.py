import unittest
from fastapi import HTTPException

import app.main as main


class BuiltInSkillTests(unittest.TestCase):
    def test_student_skill_is_role_scoped(self):
        instruction = main._skill_instruction("practice-quiz", "student")
        self.assertIn("PRACTICE QUIZ", instruction)
        with self.assertRaises(HTTPException) as error:
            main._skill_instruction("lesson-design", "student")
        self.assertEqual(error.exception.status_code, 403)

    def test_staff_skill_is_role_scoped(self):
        instruction = main._skill_instruction("rubric-review", "staff")
        self.assertIn("RUBRIC REVIEW", instruction)
        with self.assertRaises(HTTPException):
            main._skill_instruction("study-guide", "staff")

    def test_unselected_skill_catalogue_supports_natural_routing(self):
        student = main._skill_instruction(None, "student")
        staff = main._skill_instruction(None, "staff")
        self.assertIn("study-guide", student)
        self.assertIn("concept-explainer", student)
        self.assertNotIn("lesson-design", student)
        self.assertIn("lesson-design", staff)
        self.assertNotIn("study-guide", staff)

    def test_skill_id_uses_frontend_api_alias(self):
        payload = main.ChatRequest.model_validate({"message": "Explain recursion", "skillId": "concept-explainer"})
        self.assertEqual(payload.skill_id, "concept-explainer")


if __name__ == "__main__":
    unittest.main()
