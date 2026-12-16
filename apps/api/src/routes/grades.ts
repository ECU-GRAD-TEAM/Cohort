import { GradesResponse } from "@cohort/contracts";
import type { FastifyPluginAsync } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { toNumber } from "../format.ts";
import type { Prisma } from "../generated/prisma/client.ts";

type GradeRow = {
  id: string;
  offering_id: string;
  course_code: string;
  course_title: string;
  component_id: string | null;
  item: string | null;
  component_type: string | null;
  component_weight: Prisma.Decimal | null;
  score: Prisma.Decimal;
  max_score: Prisma.Decimal;
  published_at: Date;
  attempt_number: number | null;
};

type StudentCourseRow = {
  enrollment_id: string;
  course_code: string;
  course_title: string;
  term_name: string | null;
  // student_courses folds every enrolment status into these four (waitlisted rows are left out).
  enrollment_status: "enrolled" | "completed" | "withdrawn" | "failed";
  credit_hours: Prisma.Decimal | null;
  final_percentage: Prisma.Decimal | null;
  final_grade_letter: string | null;
  final_grade_points: Prisma.Decimal | null;
  attempt_number: number | null;
};

/**
 * The caller's own grades and course results. Raw SQL, because Prisma does not model the views;
 * the caller's id is a bound parameter and row-level security decides what is visible.
 *
 * Grades are the current published entries: not superseded by a newer published entry, and not
 * held back by an assessment whose results are released later. They are read from grade_entries
 * with outer joins rather than from the student_assessments view, which drops an entry with no
 * grading component and one whose component the student cannot see yet (a teacher can publish a
 * mark before the component). `item` and `componentType` are null in both of those cases.
 */
export const gradeRoutes: FastifyPluginAsync = async (app) => {
  const api = app.withTypeProvider<ZodTypeProvider>();

  api.get("/me/grades", { schema: { response: { 200: GradesResponse } } }, async (request) => {
    // One query at a time: a transaction holds a single connection.
    const [gradeRows, courseRows] = await request.withDb(async (tx) => {
      const grades = await tx.$queryRaw<GradeRow[]>`
        select g.id, g.offering_id, c.code as course_code, c.title as course_title,
               coalesce(g.component_id, a.component_id) as component_id, gc.name as item,
               gc.category::text as component_type, gc.weight as component_weight,
               g.score, g.max_score, g.published_at, sc.attempt_number
        from public.grade_entries g
        join public.course_offerings o on o.id = g.offering_id and o.tenant_id = g.tenant_id
        join public.courses c on c.id = o.course_id and c.tenant_id = o.tenant_id
        left join public.assessments a on a.id = g.assessment_id and a.tenant_id = g.tenant_id
        left join public.grade_components gc
          on gc.id = coalesce(g.component_id, a.component_id) and gc.tenant_id = g.tenant_id
        left join public.student_courses sc on sc.enrollment_id = g.enrollment_id
        where g.student_id = ${request.user.sub}::uuid
          and g.status = 'published' and g.published_at is not null
          and (a.id is null or a.grades_released_at is null or a.grades_released_at <= now())
          and not exists (
            select 1 from public.grade_entries newer
            where newer.supersedes_id = g.id and newer.status = 'published')
        order by c.code, g.published_at, g.id
      `;
      const courses = await tx.$queryRaw<StudentCourseRow[]>`
        select enrollment_id, course_code, course_title, term_name, enrollment_status,
               credit_hours, final_percentage, final_grade_letter, final_grade_points,
               attempt_number
        from public.student_courses
        where student_id = ${request.user.sub}::uuid
        order by recorded_at desc nulls last, course_code, enrollment_id
      `;
      return [grades, courses] as const;
    });

    return {
      grades: gradeRows.map((row) => {
        const score = toNumber(row.score);
        const maxScore = toNumber(row.max_score);
        return {
          id: row.id,
          offeringId: row.offering_id,
          course: { code: row.course_code, title: row.course_title },
          componentId: row.component_id,
          item: row.item,
          score,
          maxScore,
          publishedAt: row.published_at.toISOString(),
          attemptNumber: row.attempt_number,
          componentType: row.component_type,
          weight: row.component_weight === null ? null : toNumber(row.component_weight),
          percentage: maxScore > 0 ? Math.round((score / maxScore) * 10_000) / 100 : null,
        };
      }),
      courseResults: courseRows.map((row) => ({
        enrollmentId: row.enrollment_id,
        course: { code: row.course_code, title: row.course_title },
        term: row.term_name,
        status: row.enrollment_status,
        creditHours: row.credit_hours === null ? null : toNumber(row.credit_hours),
        finalPercentage: row.final_percentage === null ? null : toNumber(row.final_percentage),
        finalGradeLetter: row.final_grade_letter,
        finalGradePoints: row.final_grade_points === null ? null : toNumber(row.final_grade_points),
        attemptNumber: row.attempt_number,
      })),
    };
  });
};
