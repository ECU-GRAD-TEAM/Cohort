import asyncio
import os
from unittest import mock

from app.student.academic_records import StudentRecordRetriever, _format_gpa_records


def test_gpa_context_includes_every_term_and_latest_cumulative_value():
    rows = [
        {
            "academic_year_name": "Academic Year 2022/2023",
            "term_name": "Fall 2022/2023",
            "term_gpa": 3.38,
            "cumulative_gpa": 3.38,
        },
        {
            "academic_year_name": "Academic Year 2022/2023",
            "term_name": "Spring 2022/2023",
            "term_gpa": 2.50,
            "cumulative_gpa": 2.95,
        },
        {
            "academic_year_name": "Academic Year 2023/2024",
            "term_name": "Fall 2023/2024",
            "term_gpa": 3.72,
            "cumulative_gpa": 3.21,
        },
    ]

    context = _format_gpa_records(rows)

    assert "Fall 2022/2023: Term GPA 3.38; Cumulative GPA 3.38." in context
    assert "Spring 2022/2023: Term GPA 2.5; Cumulative GPA 2.95." in context
    assert "Fall 2023/2024: Term GPA 3.72; Cumulative GPA 3.21." in context
    assert "Latest recorded cumulative GPA: 3.21 (Fall 2023/2024)." in context
    assert "student_gpa" not in context
    assert "gpa_snapshots" not in context


def test_gpa_context_marks_missing_values_instead_of_leaving_blank():
    context = _format_gpa_records([
        {
            "term_name": "Fall 2026/2027",
            "term_gpa": None,
            "cumulative_gpa": 3.10,
        }
    ])

    assert "Term GPA not recorded" in context
    assert "Cumulative GPA 3.1" in context
    assert "Latest recorded cumulative GPA: 3.1" in context


def test_gpa_context_handles_no_records():
    assert _format_gpa_records([]) == (
        "No official GPA records were returned for the authenticated student."
    )



def test_gpa_retrieval_uses_formatted_complete_records():
    rows = [
        {
            "academic_year_name": "Academic Year 2022/2023",
            "term_name": "Fall 2022/2023",
            "term_code": "2022-F",
            "term_gpa": 3.38,
            "cumulative_gpa": 3.38,
        },
        {
            "academic_year_name": "Academic Year 2022/2023",
            "term_name": "Spring 2022/2023",
            "term_code": "2022-S",
            "term_gpa": 2.50,
            "cumulative_gpa": 2.95,
        },
        {
            "academic_year_name": "Academic Year 2023/2024",
            "term_name": "Fall 2023/2024",
            "term_code": "2023-F",
            "term_gpa": 3.72,
            "cumulative_gpa": 3.21,
        },
    ]

    async def retrieve():
        # The retriever reads its settings when it is created, so the environment comes first.
        with mock.patch.dict(os.environ, {
            "SUPABASE_URL": "https://example.supabase.co",
            "SUPABASE_PUBLISHABLE_KEY": "test-key",
        }):
            retriever = StudentRecordRetriever()
            with mock.patch.object(retriever, "_get", mock.AsyncMock(return_value=rows)):
                return await retriever.retrieve("gpa", "student-token", "student-id")

    context, sources = asyncio.run(retrieve())

    assert "Fall 2022/2023: Term GPA 3.38" in context
    assert "Spring 2022/2023: Term GPA 2.5" in context
    assert "Fall 2023/2024: Term GPA 3.72" in context
    assert "Latest recorded cumulative GPA: 3.21" in context
    assert sources
