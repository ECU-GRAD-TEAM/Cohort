export const queryKeys = {
  me: ["me"],
  terms: ["terms"],
  sections: (termId: string) => ["sections", termId],
  enrollments: ["enrollments"],
  grades: ["grades"],
  gpa: ["gpa"],
  overview: ["student-overview"],
} as const;
