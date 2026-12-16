# Cohort database

PostgreSQL schema for the unified university platform described in *A Unified AI-Powered SaaS
Platform for Universities* (sections 6.5 Core data model, 6.6 Multi-tenancy and authorisation,
7 AI layer, 8 Security and privacy). It runs on Supabase: project **GradProj**
(`gejismdqvjuygtxibdhs`, eu-west-1, Postgres 17).

122 tables, 270 row-level security policies, 12 functions clients call, and 30 tables whose
changes are written to an immutable audit log.

## Status

Every migration in `supabase/migrations` up to `20261113142259` is applied in GradProj, and the
folder mirrors GradProj; the one after it is not applied yet.
The source of truth is the `supabase_migrations` schema on GradProj
(`select version, name from supabase_migrations.schema_migrations order by version`). When the
folder and GradProj disagree, GradProj is right.

| Migration | In GradProj |
| --- | --- |
| `20261022134334_foundation` to `20261022140102_hardening` (11 files) | Applied |
| `20261022150000_builtin_time_ranges` | Applied |
| `20261025120000_prisma_compat` | Applied |
| `20261025120100_api_role` | Applied |
| Every later migration in `supabase/migrations` (through `20261113124137`) | Applied |
| `20261113131803_repoint_functions_after_profile_and_enrolment_changes` | Applied |
| `20261113142258_retire_student_self_registration` | Applied |
| `20261113142259_grant_ecu_it_officer_every_permission` | Applied |
| `20261114195033` to `20261210154911` (the student assistant's 44 migrations) | Applied |
| `20261216120000_add_directory_names` | **Not yet applied** |

`20261113131803` repairs what three of the team's 10–12 November migrations left behind:

- `20261110212400` renamed `person_profiles` to `user_profiles`, but five functions still named the
  old table. Creating a user and linking an Auth account to a university (`on_user_created`,
  `provision_auth_user_account`) failed, as did `has_permission_for_student`, `in_department` and
  `directory_search`.
- `20261112185500` dropped `enrollments.section_id`, but `enrolled_in_section`, `teaches_student` and
  the `enforce_ecu_repeat_course_policy` trigger still read it, so policies that call the first two
  failed and no enrolment could be inserted.
- The same migration made the enrolment read policy and the `student_meetings` read policy refer to
  each other, which Postgres refuses ("infinite recursion detected in policy"), so every enrolment
  read by a student or teacher failed. A `SECURITY DEFINER` helper, `teaches_enrollment`, breaks the
  loop; who may read what is unchanged.

`20261113142258` makes `enroll_in_section` and `drop_section` refuse with a clear message: students no
longer register themselves, registrars enrol them. `20261113142259` gives ECU's `it_officer` role every
permission again, after `20261109162311` cleared all role permissions.

The student assistant's migrations add read-only, student-scoped views (`student_courses`,
`student_assessments`, `student_gpa`, `student_attendance_summary`, `student_exam_schedule`,
`student_academic_calendar` and more), saved assistant conversations and memory, and two private
storage buckets. `student_courses` and `student_assessments` were then reshaped by hand in GradProj;
`scripts/db/pre-migration/20261118192545_*.sql` recreates that shape for the test build.

`20261216120000` adds `directory_names(user_ids)`, which returns the display name and title (the two
fields `directory_search` already shows everyone at the university) for given people, so a timetable
can name its lecturers. `/me/schedule` and `/me/teaching` need it.

Apply pending migrations with `npx supabase db push --remote` (below); a dry run first
(`--dry-run`) lists exactly what it would apply.

`api_role` creates `cohort_api` without a password; set one in GradProj with
`alter role cohort_api with password '...'`.

## Apply and test

```bash
npx supabase link --project-ref gejismdqvjuygtxibdhs
npx supabase db push --remote   # applies only migrations GradProj has not recorded yet

npx supabase start              # local stack (Docker)
npx supabase test db            # runs supabase/tests/rls_smoke_test.sql through pg_prove
```

`tests/rls_smoke_test.sql` seeds two universities and eight users, then signs in as each of them
and checks what they can and cannot see or change. It runs in one transaction and rolls back.
It also runs with plain `psql -f` against any database built from these migrations.

A fresh local stack (`npx supabase start`) cannot replay the migrations on its own: GradProj has
state that no migration creates, which the files in `scripts/db/pre-migration` recreate, and some
migrations only rework GradProj's real records, which `scripts/db/data-only-migrations.txt` and
`scripts/db/data-check-migrations.txt` handle. To build a database the migrations apply to, run
`npm run db:test:reset` (see the root README, step 2).


## Migrations

| File | Contents |
| --- | --- |
| `foundation` | Extensions (`pgcrypto`, `vector`, `btree_gist`), the `private` helper schema, default privileges |
| `identity` | Tenants, users, roles and permissions, profiles, privacy settings, consent; sign-up trigger; `directory_search` |
| `governance` | Audit log, data access log, break-glass access grants, retention policies, legal holds |
| `academic_structure` | Faculties, departments, programmes, buildings, rooms, terms, calendar, courses, offerings, sections, timetable |
| `enrollment_and_records` | Enrolments and waiting lists, advisors, grade scales, grading weights, append-only grades, GPA, standing; registration rules |
| `learning_and_assessment` | Materials, topics, question bank and answer keys, rubrics, assessments, attempts, answers, scores, appeals |
| `attendance_and_exams` | Attendance sessions with rotating QR codes, check-ins, exam sessions, seat plans |
| `communication` | Course chat and direct messages, moderation, announcements, events, surveys, office hours, appointments, notifications |
| `support_and_campus` | Tickets and comments, workflow automation, IT incidents, lost and found, campus map, emergency alerts |
| `ai_and_analytics` | Model registry, prompt templates, AI switches and budgets, documents and embeddings, hybrid search, AI logs, grading suggestions, risk scores |
| `hardening` | Final privilege sweep; fails if any table lacks row-level security |
| `builtin_time_ranges` | Room-clash rule on built-in ranges; drops the custom range type |
| `prisma_compat` | Unique keys on `(foreign key, tenant_id)` and an exclusion constraint for one active prompt version, which the API's Prisma schema needs |
| `api_role` | The `cohort_api` login role the backend API connects as; it has no privileges of its own and switches to `authenticated` for each request |

## Design rules

**Tenancy.** Each university is a tenant and every table carries `tenant_id`. References between
tenant-scoped rows are composite foreign keys on `(id, tenant_id)`, so a row cannot point at another
university's data even when row-level security is bypassed.

**Identity.** A user is a Supabase Auth account. An account can exist without `app_metadata` (sign-up
creates one that way) and then stays unlinked: it has no `users` row and no university. The
team's trusted server step sets `app_metadata = {"tenant_id", "user_type", "institutional_id"}`
(`user_type` is `staff` or `non_staff`), either when it creates the account or later through the Admin
API's `updateUserById`. The triggers then create the `users` row and the profile. No role is granted
automatically: the trusted step must grant roles explicitly. Students hold the `undergraduate` or
`postgraduate` role. Registrars enrol students in course offerings and assign them to class meetings
(`student_meetings`); students do not register themselves. The account stays `invited` until its email is confirmed, then becomes `active`.
`app_metadata` is only writable with the service role; the user-editable `user_metadata` supplies the
display name only.

**Authorisation (paper 6.6).** Roles grant permissions such as `academic.manage` or
`ai.settings.manage`. Teaching, enrolment and advising access is attribute-based instead: a lecturer
sees grades only for sections they teach, an advisor sees their advisees, a student sees their own
record. Policies call helpers in the `private` schema (`private.teaches_offering(...)`,
`private.can_view_student(...)`, ...). That schema is not exposed through the API.

**Administrators see aggregates by default.** To open one student's record they call
`open_record_access(student, reason, minutes)`. It writes the reason to `data_access_log`, which
the student can read, and grants time-limited access.

**Records stay exact.**
- Published grades never change; a correction is a new entry that supersedes the old one, with a reason.
- Consent records, risk scores, GPA snapshots, the audit log and the access log are append-only.
- Room double-booking, overlapping appointments, exam-room capacity and grading weights over 100% are rejected by the database.

**Exams and attendance.** Students start and submit attempts only through functions.
- The timer runs on the server, and answers stop saving at the deadline.
- Answer keys and scores live in separate tables that students cannot read until release.
- QR check-in codes rotate every 30 seconds and are checked against a secret no client can read.

**AI (paper 7).**
- Every interaction, grading suggestion and risk score records the model version and its inputs.
- `match_chunks` runs with the caller's rights, so the permission filter applies before retrieval.
- AI grade suggestions are visible only to teachers.
- Students see their own risk prediction only after opting in.
- Question clusters smaller than the tenant's `min_group_size` are hidden.

**Service role.** Backend workers (AI gateway, ingestion, prediction, notifications) use the
service role, which bypasses row-level security. Signed-in clients use the `authenticated` role.
`anon` has no access.

## Functions clients call

| Function | Who | What |
| --- | --- | --- |
| `enroll_in_section`, `drop_section` | Students | Retired: they refuse with "Students no longer register themselves". Registrars enrol students and assign their class meetings (`student_meetings`) |
| `start_attempt`, `submit_attempt` | Students | Server-timed attempts; deterministic questions scored on submission |
| `check_in` | Students | Attendance by QR code, or name entry for the teacher to confirm |
| `attendance_qr_token` | Teachers | The current QR code for a session |
| `open_record_access` | Administrators | Audited, time-limited access to one student's record |
| `directory_search` | Everyone | People search with each field masked by its owner's privacy settings |
| `start_direct_channel` | Everyone | Direct messages, if the other person's privacy settings allow it |
| `register_for_event`, `submit_survey_response` | Everyone | Capacity and waiting list; one (optionally anonymous) answer per person |
| `match_chunks` | Assistants | Hybrid vector and keyword search over documents the caller may see |

## Mapping to the paper's data model (6.5)

Every entity in section 6.5 has a table. Where the schema differs:

- **Complaint** and **Request** are `tickets` kinds, so they share one workflow, SLA and queue.
- **QuestionTag** links questions to course `topics`, which also hold learning outcomes for the heatmap.
- **Submission** is split into `submissions` (attempts), `submission_answers`, `submission_files` and
  `answer_scores`, so students can autosave answers without seeing scores.
- Added where a feature needed one:
  - Teaching structure: `programs`, `student_programs`, `section_instructors`, `advisor_assignments`, `grade_components`.
  - Materials: `material_folders`, `materials`, `material_versions`.
  - Communication: `office_hours`, `surveys`, `channel_members`, `message_reports`.
  - IT and safety: `incidents`, `emergency_alert_deliveries`.
  - AI: `ai_feature_settings`, `ai_budgets`, `prompt_templates`, `ai_grade_suggestions`, `grading_calibrations`, `risk_alerts`.
  - Governance: `record_access_grants`, `legal_holds`.

## Not covered yet

- **Retention enforcement.** Schedules and legal holds are stored; the deletion job (for example with `pg_cron`) is not written.
- **File storage.** Tables hold object paths; Supabase Storage buckets and their policies are not set up.
- **Term-end processing.** Computing final grades, GPA snapshots and academic standing is left to a backend job.
- **P3 analytics.** The governed metrics layer and forecasts behind the administrator assistant are not modelled yet.
- **Data residency.** GradProj is in eu-west-1. Section 8.1 notes that Egypt's Law 151 restricts moving personal data abroad, so real student data may need an in-country region.
