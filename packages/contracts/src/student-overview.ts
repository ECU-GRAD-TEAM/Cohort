import { z } from "zod";

export const StudentOverviewResponse = z.object({
  attendance: z.object({
    totalSessions: z.number().int().nonnegative(),
    attendedSessions: z.number().int().nonnegative(),
    percentage: z.number().min(0).max(100).nullable(),
  }),
  activeCourses: z.number().int().nonnegative(),
  registeredCreditHours: z.number().nonnegative(),
  upcomingExams: z.array(z.object({
    id: z.uuid(),
    courseCode: z.string(),
    courseTitle: z.string(),
    title: z.string().nullable(),
    startsAt: z.iso.datetime(),
    endsAt: z.iso.datetime(),
    room: z.string().nullable(),
    building: z.string().nullable(),
    seat: z.string().nullable(),
  })),
  academicDates: z.array(z.object({
    id: z.uuid(),
    title: z.string(),
    kind: z.string(),
    startsOn: z.iso.date(),
    endsOn: z.iso.date(),
    location: z.string().nullable(),
  })),
});
export type StudentOverviewResponse = z.infer<typeof StudentOverviewResponse>;
