# Cohort LMS — Administrator Workspace Specification

**Document Status:** Ready for Approval  
**Target Package:** `@cohort/web` (`Cohort/apps/web/`, React 19.1 + Vite 6 + Tailwind CSS v4 + `lucide-react`)  
**Languages:** English (LTR) & Arabic (RTL)  
**Target Roles Supported:** `Student`, `Academic Staff`, `Administrator`  

---

## 1. Goal & Persona

### 1.1 Purpose
Extend **Cohort LMS** with a complete, bilingual (**English LTR / Arabic RTL**) **Administrator Workspace** that governs university-wide users, faculties/departments, course catalog & capacities, course registrations & waitlists, master timetables & exam seating, formal petitions/grievances/support escalations, institutional announcements & AI-indexed regulations, AI policy guardrails, and executive analytics—while synchronizing live with existing **Student** and **Academic Staff** workspaces.

### 1.2 Primary Persona
- **Name:** Dr. Elena Vance (`د. إيلينا فانس`)
- **Account ID / Directory Key:** `AD-1002` (`p-elena`)
- **Title / Role:** Academic Registrar & Admissions Director (`مسجلة الجامعة ومديرة القبول`)
- **Department:** Academic Affairs Office (`مكتب الشؤون الأكاديمية`)
- **Email:** `registrar@cohort.edu`
- **Office Location:** `Admin Bldg · Room A-102` (`buildingId: 'Admin Bldg'`)
- **Office Hours:** `Sun–Thu 09:00–15:30`
- **Primary Admin Collaborator:** Mr. Tarek Mansour (`p-tarek` · `أ. طارق منصور`), Student Affairs & Petitions Director (`Admin Bldg · Room A-105`)

### 1.3 Strict Role Boundaries
- **Student:** Learns inside enrolled courses, submits interactive assignments/quizzes, tracks personal schedule & calendar, registers up to 7 courses, submits academic petitions & support tickets, and uses the Study AI Assistant.
- **Academic Staff (Lecturers & TAs):** Operates *inside* assigned courses and advising rosters—manages course materials, assessment templates, grading rubrics, session attendance, advising slots, and section analytics.
- **Administrator:** Operates *above* individual courses—manages institutional user accounts/roles, faculties & departments, course catalog prerequisites/seat caps, registration & add/drop windows, campus-wide room/exam timetables, SLA-tracked petitions & tickets, official broadcasts/regulations, AI policy & quotas, and university-wide analytics.
- **Out of Scope (IT Staff & Enterprise Bloat):** Technical server infrastructure telemetry (cluster CPU, database shards, API gateway traces), live SCIM/Okta/FIDO2 hardware key orchestration, ERP tuition/margin accounting simulators, on-prem multi-LLM inference cluster routing, cryptographic SHA-256 ledger hashing, and automated anti-collusion 1.5m exam floorplan generators are intentionally excluded to preserve Cohort's focused academic LMS experience.

---

## 2. Functional & Non-Functional Requirements

### 2.1 Visual Design System & Brand Tokens
Strictly inherit Cohort's existing warm academic editorial palette (zero cool/unreadable blue panels and zero `"Wayground"` naming anywhere in filenames, exported symbols, DOM IDs, or UI strings):
- **Primary Brand Crimson:** `#B81104` (hover `#940E03`, deep accent `#960D03`)
- **Lemon Chiffon Highlights:** `#FFFACD` (border `#E9DBA9`, soft wash `#FFF9E4`)
- **Canvas & Surfaces:** `#FCFBF6` canvas, `#FFFFFF` cards (`1px solid #E8E3D9` hairline borders, `12px–16px` radius)
- **Typography & Ink:** `#302521` primary espresso ink, `#6E645D` secondary stone muted ink; `tabular-nums` (`font-variant-numeric: tabular-nums`) on all KPIs, credits, room capacities, budgets, SLA hours, and percentages
- **Semantic Statuses:**
  - Success (`Approved`, `Active`, `Published`, `Confirmed`, `Graded`, `Open`, `Resolved`, `Completed`): `#16845B` on `#E8F5EC`
  - Warning (`Pending`, `Pending Advisor`, `Under Review`, `Needs review`, `Upcoming`, `Waitlisted`, `Developing`): `#B76E00` on `#FEF5E7`
  - Danger (`Rejected`, `Hold`, `Suspended`, `Escalated`, `Overdue`): `#C93636` on `#FFE9E5`
  - Scheduled (`Scheduled`, `In Lecture`, `In Lab C-102`): `#960D03` on `#FFFACD`
  - Archived / Withdrawn (`Draft`, `Archived`, `Withdrawn`): `#5D514A` on `#F3EFE6`
- Replace the single leftover `#E0EBF4` light-blue accent on `CS310` in `seedData.js` with `#FFF9E4`.

### 2.2 Bilingual (EN/AR) & RTL Parity
- Every heading, tab, KPI card, table header, slide-over drawer, confirmation prompt, audit entry, toast notification, and status badge translates cleanly via `t(en, ar)` and `lang === 'ar'`.
- All spacing and alignment utilities use logical CSS properties (`ms-*`, `me-*`, `ps-*`, `pe-*`, `start-*`, `end-*`, `text-start`, `text-end`).
- `StatusBadge.jsx` consumes `useCohort()` and maps all canonical statuses (including `Resolved`, `Archived`, `Waitlisted`, `Withdrawn`, `Escalated`, `Completed`, `In Lab C-102`) through an Arabic dictionary when `lang === 'ar'`.

### 2.3 Accessibility (WCAG 2.2 AA) & UI/UX Craft
- **Minimum Touch Targets:** `min-h-[44px]` on interactive buttons, switches, and inputs; `min-w-0` on `FloatingDock` flex buttons so 6-item labels truncate cleanly at `375px` mobile width without horizontal overflow.
- **Responsive Data Tables:** Wrapped in `overflow-x-auto` containers with `44px` warm ivory headers (`#FCFBF6`) and `52px` rows.
- **Accessible Slide-Over Inspector (`AdminSlideOver.jsx`):** Uses `role="dialog" aria-modal="true"`, `aria-labelledby`, a keyboard `Tab`/`Shift+Tab` focus trap, `Escape` dismissal restoring focus to the triggering element, and an explicit inline confirmation step for irreversible/high-impact actions (suspending users, publishing regulations, processing overrides, deciding petitions).
- **Accessible Controls:** `role="switch"` + `aria-checked` + `aria-describedby` on AI/policy toggles; `aria-pressed` on filter pills; `role="log" aria-live="polite"` on chat logs; `document.documentElement` `.reduce-motion` support.

### 2.4 Security, Data Isolation & Robustness
- **Defensive Persistence (`CohortContext.jsx`):** Validate `localStorage` JSON payload shape before merging over `INITIAL_SEED` (guard against primitive/array payloads, non-array collection keys, and missing nested `profiles`/`prefs` role keys). Bump `STORAGE_KEY` to `'cohort-lms-v7'`.
- **Cross-Student Privacy Isolation:** Student views filter `registrations`, `petitions`, `appointments`, and `gradeReviews` by `studentId === profile.id || student === profile.name` so `Sara Al-Mansoor` and `Omar Khaled` records never leak into `Alex Chen`'s view, while **Academic Staff** and **Administrator** views retain authorized oversight.
- **Safe CSV Export (`utils/exportCsv.js`):** Neutralize OWASP CSV formula injection (`^[=+\-@\t\r]` prefixed with `'`), escape RFC 4180 quotes, prepend UTF-8 BOM `\uFEFF` for Arabic Excel compatibility, and call `URL.revokeObjectURL` after download.
- **Safe iCalendar Export (`SchedulePage.jsx`):** Escape `\`, `\r`, `\n`, `;`, and `,` in all `.ics` event fields and include mandatory `DTSTAMP`.

---

## 3. Navigation, Screen Flow & Interaction Design

### 3.1 Shell Integration (`Header` & `FloatingDock`)
- **Top Header (`Header.jsx`):**
  - Role switcher supports strictly 3 academic roles: `Student` (`طالب`), `Academic Staff` (`عضو هيئة تدريس`), and `Administrator` (`الإدارة الجامعية`).
  - Portal subtitle updates to `Administration Portal` / `بوابة الإدارة الجامعية`.
  - **Global Search Modal (`⌘K` / `/`):** Upgraded with keyboard focus trap, Arabic metadata haystacks (`departmentAr`, `categoryAr`, `zoneAr`, `roomsAr`, `topicAr`), and role-accurate chat routing (`direct-p-leila` for Staff/Admin; self-chat hidden).
  - **Profile Hub Dropdown (Admin Mode):** Quick links to **University Analytics** (`academic-affairs`), **Executive AI Assistant** (`assistant`), **Campus Map** (`map`), **Support Desk** (`support`), **Profile** (`profile`), and **Preferences** (`settings`).
- **6-Item Unified Floating Dock (`Administrator` Mode):**
  1. **Home** (`dashboard`)
  2. **Directory** (`admin-directory`)
  3. **Enrolments** (`registration`)
  4. **Timetable** (`schedule`)
  5. **Governance** (`admin-governance`)
  6. **Chats** (`messages`)

### 3.2 Screen Specifications (Approach A + Slide-Over Inspector)

#### Screen 1: Executive Command Center (`DashboardPage.jsx` — `Administrator` Mode)
- **Red Hero Banner:** Greets Dr. Elena Vance (`AD-1002`), shows Fall 2026 operational readiness (active offerings, timetable clash count, registration window status), and provides two primary CTAs: `+ Broadcast Notice` (opens Governance Announcements tab) and `Open Governance Queue`.
- **4 `tabular-nums` Bento KPI Cards:**
  1. **Campus Population:** Active Students, Academic Staff & Administrators count (derived from `data.directoryUsers`).
  2. **Term Seat Capacity:** Overall course fill rate (`enrolled / capacity` across `data.courses`).
  3. **Pending Queue:** Combined count of pending petitions, pending registrations, and open support tickets.
  4. **Monthly AI Quota:** Current AI token spend vs. configured monthly cap (from `data.aiGovernance`).
- **2-Column Operational Split:**
  - **Left Column — Urgent Triage Queue & Department Capacity:** Actionable queue combining top pending petitions, unapproved registrations, and escalated support tickets with 1-click *Inspect* / *Quick Approve* actions, followed by department seat-utilization progress bars.
  - **Right Column — Academic Milestones & Campus Broadcasts:** Editable/publishable Fall 2026 term milestone timeline (`academicCalendar.milestones`), registration & exam-seat release status pills, and active institutional announcements.

#### Screen 2: Directory, Faculties & Catalog (`AdminDirectoryPage.jsx` — `admin-directory`)
3 horizontal tabs paired with `AdminSlideOver` for creation, inspection, and bulk import:
1. **Users & Roles Tab:**
   - Search input + Role filter pills (`All`, `Student`, `Academic Staff`, `Administrator`) + Lifecycle filter (`All`, `Active`, `Admitted`, `Graduated`, `Archived`).
   - Bulk selection checkboxes with batch lifecycle action bar (`Set Active`, `Archive`).
   - Table (`44px` header / `52px` rows): Name & ID, Primary Role & Secondary Tag, Department, Email/Room, Lifecycle `StatusBadge`, and `Inspect` action.
   - **Slide-Over Drawers:** `+ Add User` form (`validateRecord('users', ...)`), **Bulk CSV Import** (`parseCSV` preview + validation summary), and **User Inspector** (edit role/secondary role, transition lifecycle state with confirmation, log audit entry).
2. **Faculties & Departments Tab:**
   - Cards/Table of institutional departments (Computer Science, Information Systems, Software Engineering, Artificial Intelligence, General Sciences) showing Department Head, Faculty, active courses, student headcount, and status.
   - Slide-Over editor to add or update department head, faculty assignment, and status.
3. **Courses & Sections Tab:**
   - Course offerings table showing Course Code, Title (EN/AR), Credits, Prerequisite, Lecturer/TA, Enrolled / Capacity bar, and status.
   - Slide-Over form to add or edit course offerings & section seat caps (enforcing `validateRecord('offerings', ...)` capacity and prerequisite non-self-reference rules), synced live to `data.courses` and `COURSE_CATALOG` extensions.

#### Screen 3: Registrar Enrolments, Overrides & Waitlists (`RegistrationPage.jsx` — `Administrator` Mode)
- **Registration Window Control Banner:** Toggle switch (`Registration & Add/Drop Window: Open / Closed`) reflected immediately on the Student `RegistrationPage`.
- **Cross-Student Registration & Waitlist Ledger:** Filterable by `All`, `Pending Advisor`, `Approved`, `Waitlisted`, `Rejected`, `Withdrawn`.
- **Registrar Actions:**
  - `Approve`: Approves request and syncs its Lecture/Lab/Section slots into `data.schedule` and increments course `enrolled`.
  - `Override Approve`: Allows Registrar prerequisite/capacity override with mandatory reason logged to `data.auditLog`.
  - `Promote Waitlist`: Promotes `Waitlisted` entries to `Approved` when seats open.
  - `Reject` / `Withdraw`: Updates status and removes synced schedule slots cleanly.

#### Screen 4: Master Campus Timetable, Rooms & Exams (`SchedulePage.jsx` — `Administrator` Mode)
- **Master View:** Displays all scheduled Lectures, Labs, Sections, Office Hours, and Exam blocks across every building and instructor (`data.schedule` unfiltered by individual user), with filters by Course, Day, Session Type, and Building.
- **Clash-Checked Session & Exam Builder:** Add new Lecture, Lab, Section, or Exam sessions validated against all campus rooms and instructors via `validateRecord('timetable', ...)`.
- **Room Utilization & Exam Seating Governance:** Building capacity utilization summary + **Exam Seat Numbers Release** toggle (`data.academicCalendar.examSeatsReleased`), synced with Student Exam views + Landscape Printable Master Timetable (`@media print`).

#### Screen 5: Institutional Governance Hub (`AdminGovernancePage.jsx` — `admin-governance`)
4 horizontal tabs paired with `AdminSlideOver`:
1. **Requests & Petitions Queue:**
   - Unified triage desk combining Student Academic Petitions (`data.petitions`) and Support Tickets (`data.supportTickets`), filterable by Status (`Pending Advisor`, `Under Review`, `Escalated`, `Approved`, `Resolved`, `Rejected`) and Priority.
   - **Right Slide-Over Dossier:** Displays requester details, category, SLA target, private **Admin/Staff Internal Notes** composer, owner assignment (`Dr. Elena Vance`, `Mr. Tarek Mansour`, `Dr. Leila Hassan`), and confirmed decision buttons (`Approve`, `Request Info`, `Escalate`, `Resolve`, `Reject`) that immediately update Student views and append to `data.auditLog`.
2. **Announcements & Regulations:**
   - **Targeted Broadcast Composer:** Title (EN/AR), Audience Scope (`All Campus`, `Student`, `Academic Staff`, `Department`), Emergency Alert banner toggle (overrides quiet hours via priority notification), and publish button writing live to `data.announcements` and `data.notifications`.
   - **Regulations Library:** Versioned university rules (e.g., *Attendance 85% Minimum Policy v2.1*, *7-Course Maximum Term Load Regulation v1.4*, *Academic Integrity & AI Citation Policy v1.2*) with effective dates, status, and **Indexed for AI Assistant** toggle + Slide-Over add/edit form.
3. **AI Governance & Quotas:**
   - Interactive role-scoped switches (`role="switch"`, `aria-checked`, `aria-describedby`):
     - `Student Study Assistant` (`studentAssistantEnabled`)
     - `Exam-Window AI Lock` (`examWindowLock` — disables Student AI during active exams with a clear banner on `AssistantPage`)
     - `Mandatory Human Review for Staff Grading` (`staffGradingHitl`)
     - `Admin Executive AI Analytics` (`adminExecutiveAiEnabled`)
   - Monthly budget/token quota controls (`monthlyBudgetUsd`, `monthlySpendUsd`, `tokenUsedMillions`, `tokenLimitMillions`) and editable **Student AI Consent & Disclosure Banner**.
4. **Audit Log:**
   - Filterable chronological ledger of all Admin actions (role changes, CSV imports, catalog edits, overrides, petition decisions, regulation updates, AI policy edits) with **Export Audit CSV** via `exportCsv.js`.

#### Screen 6: Secondary & Shared Role-Adapted Pages
- **University Analytics (`AcademicAffairsPage.jsx` — `Administrator` Mode):** Cross-department enrollment saturation, 85% attendance compliance overview, course grade distribution, at-risk cohort counts, and safe CSV export (`exportCsv.js`).
- **Executive AI Assistant (`AssistantPage.jsx` — `Administrator` Mode):** Governed executive query chips (*"Which sections are above 90% capacity?"*, *"Summarize overdue petitions & pending registrations"*, *"Show current AI policy & monthly quota"*) and live enforcement of `aiGovernance` switches (`examWindowLock`, `studentAssistantEnabled`, and dynamic `disclosureText` + indexed `regulations` citations when used by Students/Staff).
- **Institutional Chats (`MessagesPage.jsx` — `Administrator` Mode):** Channel filters for `All`, `Academic Staff`, `Students`, `Courses`, and `Admin Team` (`Mr. Tarek Mansour`), excluding `p-elena` self-thread, and supporting advising/registrar escalations cleanly.
- **Profile, Preferences, Notifications, Map & Support (`ProfilePage.jsx`, `SettingsPage.jsx`, `NotificationsPage.jsx`, `MapPage.jsx`, `SupportPage.jsx`):** Full `Administrator` branches replacing all binary `role === 'Student' ? ... : ...` checks.

---

## 4. Architecture, File Map & Data Model

### 4.1 New & Modified Files (`Cohort/apps/web/`)
| Status | File Path | Purpose |
| :--- | :--- | :--- |
| **New** | `src/components/admin/AdminSlideOver.jsx` | Accessible slide-over drawer (`role="dialog"`, focus trap, Escape return, confirmation prompt). |
| **New** | `src/components/pages/AdminDirectoryPage.jsx` | Users & Roles CRUD + CSV import, Faculties & Departments, Courses & Sections. |
| **New** | `src/components/pages/AdminGovernancePage.jsx` | Requests & Petitions Dossier Queue, Broadcasts & AI-Indexed Regulations, AI Policy Controls, Audit Log. |
| **New** | `src/utils/exportCsv.js` | Shared formula-safe CSV serializer & `URL.revokeObjectURL` downloader. |
| **Rename & Update** | `src/components/common/AssessmentTemplateStudio.jsx` | Renamed from `WaygroundTemplateStudio.jsx`; symbols `AssessmentBuilder`/`AssessmentPlayer`, DOM IDs `ats-*`, sorted Match options, quiz persistence. |
| **Update** | `src/data/seedData.js` | Add `Administrator` profile/prefs/notifications, `directoryUsers`, `departments`, `academicCalendar`, `regulations`, `aiGovernance`, `supportTickets`, `auditLog`; diversify `COURSE_CATALOG` slots & replace `#E0EBF4`. |
| **Update** | `src/context/CohortContext.jsx` | Bump `STORAGE_KEY` to `'cohort-lms-v7'`, defensive schema loader, 3-role `VALID_ROLES`, `logAudit` helper. |
| **Update** | `src/App.jsx` | Register `admin-directory` & `admin-governance` in `PAGE_MAP`, warm tokens `#FCFBF6`/`#302521`, `.no-print` toast. |
| **Update** | `src/utils/validation.js` | Fix `validateRecord` schema for `MCQ`/`True/False`/`Match` without input mutation, student-scoped `validateCourseRegistration` excluding `Rejected`, minute-based overlap math. |
| **Update** | `src/components/common/StatusBadge.jsx` | Consume `useCohort()`, complete `STATUS_LABELS_AR` & missing badges (`Resolved`, `Archived`, `Waitlisted`, `Withdrawn`, `Escalated`, `Completed`, `In Lab C-102`). |
| **Update** | `src/components/layout/Header.jsx`, `FloatingDock.jsx`, `ProfileHubNav.jsx`, `GlobalSearchModal.jsx` | 3-role shell support, `min-w-0` mobile dock fix, modal focus trap, Arabic search haystacks, Staff/Admin chat routing. |
| **Update** | `src/components/pages/DashboardPage.jsx`, `RegistrationPage.jsx`, `SchedulePage.jsx`, `AcademicAffairsPage.jsx`, `AssistantPage.jsx`, `MessagesPage.jsx`, `MapPage.jsx`, `CoursesPage.jsx`, `GradingPage.jsx`, `ProfilePage.jsx`, `SettingsPage.jsx`, `NotificationsPage.jsx`, `SupportPage.jsx` | Explicit `Administrator` modes + shared bug/isolation/localization fixes. |
| **Update** | `tests/validation.mjs` | Expanded unit tests covering `COURSE_CATALOG` non-clash registration, `MCQ`/`True/False`/`Match` schema, CSV formula escaping, and Admin data integrity. |

### 4.2 New Data Schemas in `INITIAL_SEED` (`seedData.js`)
```js
// INITIAL_PROFILES.Administrator
{
  id: 'AD-1002',
  name: 'Dr. Elena Vance',
  nameAr: 'د. إيلينا فانس',
  email: 'registrar@cohort.edu',
  phone: '+20 100 555 0199',
  department: 'Academic Affairs & Registrar',
  departmentAr: 'الشؤون الأكاديمية والتسجيل',
  rank: 'Academic Registrar & Admissions Director',
  rankAr: 'مسجلة الجامعة ومديرة القبول',
  officeRoom: 'Admin Bldg · Room A-102',
  officeHoursNote: 'Registrar desk hours: Sun–Thu 09:00–15:30',
  officeHoursNoteAr: 'ساعات مكتب المسجل: الأحد–الخميس ٠٩:٠٠–١٥:٣٠',
}

// INITIAL_PREFS.Administrator
{
  petitions: true,
  registrations: true,
  supportTickets: true,
  announcements: true,
  chats: true,
  auditAlerts: true,
  emailDigest: true,
  pushAlerts: true,
  quietStart: '21:00',
  reduceMotion: false,
}

// Additional reactive collections in INITIAL_SEED:
// - directoryUsers: Array seeded from DIRECTORY_PEOPLE with lifecycle ('Active'|'Admitted'|'Graduated'|'Archived') & secondaryRole
// - departments: [{ id, code, name, nameAr, faculty, facultyAr, head, headAr, activeCourses, studentCount, status }]
// - academicCalendar: { term, termAr, registrationWindowOpen: true, addDropDeadline: '2026-11-22', examSeatsReleased: false, milestones: [...] }
// - regulations: [{ id, code, title, titleAr, category, version, effectiveDate, status, ragIndexed, summary, summaryAr }]
// - aiGovernance: { studentAssistantEnabled: true, examWindowLock: false, staffGradingHitl: true, adminExecutiveAiEnabled: true, monthlyBudgetUsd: 1200, monthlySpendUsd: 742, tokenUsedMillions: 14.8, tokenLimitMillions: 25, disclosureText, disclosureTextAr }
// - supportTickets: [{ id, category, subject, subjectAr, details, requesterName, requesterRole, priority, assignedTo, internalNotes: [], status, date }]
// - auditLog: [{ id, at, actor, role, action, target, detail }]
```

### 4.3 Live Cross-Role Sync Matrix
| Administrator Action | Affected Shared State | Live Effect on Student / Academic Staff |
| :--- | :--- | :--- |
| Add/Archive User or Import CSV | `data.directoryUsers` | Appears immediately in `GlobalSearchModal`, `MapPage` directory, and `MessagesPage` channels. |
| Add/Edit Course or Section Cap | `data.courses`, `data.customOfferings` | Reflects immediately on `CoursesPage`, `RegistrationPage` seat capacity, and `AcademicAffairsPage`. |
| Toggle Registration Window / Override / Approve | `data.academicCalendar.registrationWindowOpen`, `data.registrations`, `data.schedule` | `RegistrationPage` shows Open/Closed banner; approved Lecture/Lab/Section slots appear on Student `SchedulePage` & print view. |
| Schedule Campus Session / Toggle Exam Seat Release | `data.schedule`, `data.academicCalendar.examSeatsReleased` | New sessions enforce global clash checks and appear on `SchedulePage` & `MapPage`; exam seat release state updates Student exam info. |
| Approve / Resolve Petition or Support Ticket | `data.petitions`, `data.supportTickets`, `data.notifications` | Student sees updated status & resolution note in `AcademicAffairsPage` / `SupportPage`; Staff notes stay hidden from Students. |
| Publish Broadcast / Index Regulation | `data.announcements`, `data.regulations`, `data.notifications` | Appears on Student & Staff Dashboards and Notification Centre; indexed regulations are cited by `AssistantPage`. |
| Toggle AI Policy Switch / Update Disclosure | `data.aiGovernance` | Toggling `examWindowLock` or `studentAssistantEnabled` immediately locks/enables Student AI prompt submission on `AssistantPage` with the updated disclosure banner. |

---

## 5. Phased Implementation Plan

1. **Phase 1 — Foundation, Navigation Shell & Shared Fixes**
   - Update `seedData.js` (Admin profile/prefs/notifications, `directoryUsers`, `departments`, `academicCalendar`, `regulations`, `aiGovernance`, `supportTickets`, `auditLog`, non-overlapping `COURSE_CATALOG` presets, replace `#E0EBF4`).
   - Harden `CohortContext.jsx` (`cohort-lms-v7`, defensive `localStorage` loader, 3-role switcher, `logAudit`), update `validation.js` (`MCQ`/`True/False`/`Match`, minute-based clash check, exclude `Rejected`), create `utils/exportCsv.js` and `components/admin/AdminSlideOver.jsx`.
   - Upgrade `StatusBadge.jsx` (EN/AR map), `Header.jsx`, `FloatingDock.jsx` (`min-w-0`), `ProfileHubNav.jsx`, `GlobalSearchModal.jsx` (focus trap + Arabic search + Staff/Admin routing), and `App.jsx` (`PAGE_MAP`).
2. **Phase 2 — Executive Dashboard & Directory / Catalog (`AdminDirectoryPage.jsx`)**
   - Build `Administrator` Executive Command Center inside `DashboardPage.jsx`.
   - Build `AdminDirectoryPage.jsx` with 3 tabs (**Users & Roles** + CSV Import, **Faculties & Departments**, **Courses & Sections**) and Slide-Over inspector/forms.
3. **Phase 3 — Registrar Enrolments & Master Timetable (`RegistrationPage`, `SchedulePage`, `MapPage`)**
   - Add `Administrator` mode to `RegistrationPage.jsx` (window toggle, overrides, waitlist promotion, schedule slot sync) and fix cross-student registration isolation.
   - Add `Administrator` mode to `SchedulePage.jsx` (master campus timetable, global room clash detection, exam seat release toggle, fixed `.ics` escaping, localized print sheet) and role-filter `MapPage.jsx`.
4. **Phase 4 — Governance Hub (`AdminGovernancePage.jsx`), Live AI Policy & Support**
   - Build `AdminGovernancePage.jsx` (**Requests & Petitions Queue** with private staff notes, **Announcements & Regulations**, **AI Governance & Quotas**, **Audit Log** + CSV export).
   - Wire `AssistantPage.jsx` (`Administrator` Executive mode + live `aiGovernance` lock/disclosure/RAG rules + scoped filter fix) and `SupportPage.jsx` (sync with `data.supportTickets`, accessible labels).
5. **Phase 5 — University Analytics, Shared Page Polish & Verification**
   - Add `Administrator` mode to `AcademicAffairsPage.jsx` (University Analytics + CSV export) and fix Student petition isolation + GPA floor.
   - Update `MessagesPage.jsx`, `ProfilePage.jsx`, `SettingsPage.jsx`, `NotificationsPage.jsx`, and `CoursesPage.jsx`/`GradingPage.jsx` for 3-role support & EN/AR sync.
   - Rename `WaygroundTemplateStudio.jsx` → `AssessmentTemplateStudio.jsx` (`AssessmentBuilder`, `AssessmentPlayer`, `ats-*` IDs) and fix `Match` order & grade sync.
   - Expand `tests/validation.mjs` and verify via `npm test` and `npm run build`.
