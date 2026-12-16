import { StudentOverviewResponse } from "@cohort/contracts";
import type { FastifyPluginAsync } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import type { Prisma } from "../generated/prisma/client.ts";

type AttendanceRow = {
  total_sessions: number;
  attended_sessions: number;
  excused_sessions: number;
  attendance_percentage: Prisma.Decimal | null;
};
type ExamRow = {
  exam_session_id: string;
  course_code: string;
  course_title: string;
  exam_title: string | null;
  starts_at: Date;
  ends_at: Date;
  room_code: string | null;
  building_name: string | null;
  seat_number: string | null;
};
type CalendarRow = {
  event_id: string;
  event_title: string;
  event_kind: string;
  starts_on: Date;
  ends_on: Date;
  location: string | null;
};

/** Prisma reads a `date` column as midnight UTC, so its ISO string starts with the calendar date. */
const isoDate = (value: Date) => value.toISOString().slice(0, 10);

/** A compact, caller-scoped view of the student's real upcoming academic activity. */
export const studentOverviewRoutes: FastifyPluginAsync = async (app) => {
  app.withTypeProvider<ZodTypeProvider>().get(
    "/me/overview",
    { schema: { response: { 200: StudentOverviewResponse } } },
    async (request) => {
      const data = await request.withDb(async (tx) => {
        const attendance = await tx.$queryRaw<AttendanceRow[]>`
          select coalesce(sum(total_sessions), 0)::int as total_sessions,
                 coalesce(sum(attended_sessions), 0)::int as attended_sessions,
                 coalesce(sum(excused_sessions), 0)::int as excused_sessions,
                 case when sum(total_sessions - excused_sessions) > 0
                   then round(100.0 * sum(attended_sessions) / sum(total_sessions - excused_sessions), 1)
                   else null end as attendance_percentage
          from public.student_attendance_summary
          where student_id = ${request.user.sub}::uuid
        `;
        const courses = await tx.$queryRaw<{ active_courses: number; credit_hours: Prisma.Decimal | null }[]>`
          select count(*)::int as active_courses,
                 coalesce(sum(credit_hours), 0) as credit_hours
          from public.student_courses
          where student_id = ${request.user.sub}::uuid
            and enrollment_status = 'enrolled'
        `;
        const exams = await tx.$queryRaw<ExamRow[]>`
          select exam_session_id, course_code, course_title, exam_title,
                 starts_at, ends_at, room_code, building_name, seat_number
          from public.student_exam_schedule
          where student_id = ${request.user.sub}::uuid
            and starts_at >= now()
          order by starts_at asc
          limit 5
        `;
        const calendar = await tx.$queryRaw<CalendarRow[]>`
          select event_id, event_title, event_kind, starts_on, ends_on, location
          from public.student_academic_calendar
          where student_id = ${request.user.sub}::uuid
            and ends_on >= current_date
            and event_state not in ('cancelled', 'archived')
          order by starts_on asc, event_title asc
          limit 5
        `;
        return { attendance: attendance[0], courses: courses[0], exams, calendar };
      });

      return {
        attendance: {
          totalSessions: data.attendance?.total_sessions ?? 0,
          attendedSessions: data.attendance?.attended_sessions ?? 0,
          percentage: data.attendance?.attendance_percentage === null || data.attendance?.attendance_percentage === undefined
            ? null : Number(data.attendance.attendance_percentage),
        },
        activeCourses: data.courses?.active_courses ?? 0,
        registeredCreditHours: data.courses?.credit_hours == null ? 0 : Number(data.courses.credit_hours),
        upcomingExams: data.exams.map((exam) => ({
          id: exam.exam_session_id,
          courseCode: exam.course_code,
          courseTitle: exam.course_title,
          title: exam.exam_title,
          startsAt: exam.starts_at.toISOString(),
          endsAt: exam.ends_at.toISOString(),
          room: exam.room_code,
          building: exam.building_name,
          seat: exam.seat_number,
        })),
        academicDates: data.calendar.map((event) => ({
          id: event.event_id,
          title: event.event_title,
          kind: event.event_kind,
          startsOn: isoDate(event.starts_on),
          endsOn: isoDate(event.ends_on),
          location: event.location,
        })),
      };
    },
  );
};
