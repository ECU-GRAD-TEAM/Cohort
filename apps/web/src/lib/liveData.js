// Turns the API's answers into the shapes the pages already use (data.courses, data.schedule and
// the profile), so the pages read real data without being rewritten. Plain JavaScript with no
// browser or build dependencies, so tests/live-data.mjs can run it under Node.

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const ACCENTS = ['#FFF2B5', '#DDEBFF', '#E3F4E8', '#FCE4EC', '#EDE7F6', '#FFE9D6'];

/** Role keys a university gives its students. */
export const STUDENT_ROLES = ['undergraduate', 'postgraduate'];

/** Role keys a university gives its administrators. */
export const ADMIN_ROLES = ['administrator', 'university_admin', 'tenant_admin', 'super_admin'];

/**
 * Which workspace a person sees: Administrator for administrator roles, Student with a student role,
 * Academic Staff for any other staff account. A non-staff account without a student role sees the student workspace, empty.
 */
export function workspaceRole(me) {
  if (me.roles.some((role) => ADMIN_ROLES.includes(role))) return 'Administrator';
  if (me.roles.some((role) => STUDENT_ROLES.includes(role))) return 'Student';
  return me.userType === 'staff' ? 'Academic Staff' : 'Student';
}

function minutes(clock) {
  const [h, m] = clock.split(':').map(Number);
  return h * 60 + m;
}

function capitalize(word) {
  return word ? word[0].toUpperCase() + word.slice(1) : word;
}

// The university week runs Sunday to Saturday, so Sunday (ISO weekday 7) comes first.
const sundayFirst = (weekday) => weekday % 7;

/** The date (YYYY-MM-DD) of the given ISO weekday in the week of `today`, Sunday first. */
export function dateInWeek(weekday, today = new Date()) {
  const offset = sundayFirst(weekday) - today.getDay();
  const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset);
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** /me/schedule meetings as timetable slots, Sunday first. */
export function toScheduleItems(meetings, today = new Date()) {
  const ordered = [...meetings].sort((a, b) => sundayFirst(a.weekday) - sundayFirst(b.weekday));
  return ordered.map((m) => ({
    id: m.id,
    courseCode: m.course.code,
    courseName: m.course.title,
    courseNameAr: m.course.title,
    sectionCode: m.section.code,
    type: capitalize(m.type),
    day: DAYS[m.weekday - 1],
    date: dateInWeek(m.weekday, today),
    start: m.startsAt,
    end: m.endsAt,
    duration: `${minutes(m.endsAt) - minutes(m.startsAt)} min`,
    lecturer: m.instructors.join(', ') || '—',
    location: [m.room, m.building].filter(Boolean).join(' · ') || '—',
    buildingId: null,
    enrolled: null,
    forStudent: m.role === 'student',
    forStaff: m.role === 'teacher',
  }));
}

/** Each course's published grades averaged as a percentage, or null without any. */
function averageByCourse(grades) {
  const sums = new Map();
  for (const g of grades) {
    const entry = sums.get(g.course.code) ?? { total: 0, count: 0 };
    entry.total += (g.score / g.maxScore) * 100;
    entry.count += 1;
    sums.set(g.course.code, entry);
  }
  return new Map([...sums].map(([code, { total, count }]) => [code, Math.round(total / count)]));
}

function teachersOf(meetings, code, types) {
  const names = new Set();
  for (const m of meetings) {
    if (m.course.code === code && types.includes(m.type)) m.instructors.forEach((name) => names.add(name));
  }
  return [...names].join(', ');
}

function courseCard(index, code, title, credits) {
  return {
    id: code,
    name: title,
    nameAr: title,
    credits,
    accent: ACCENTS[index % ACCENTS.length],
    symbol: code.replace(/[^A-Z]/gi, '').slice(0, 3) || '{ }',
    topic: '',
    topicAr: '',
    progress: null,
    attendance: null,
  };
}

/** A student's current courses: enrolled or waitlisted, from /me/enrollments, /me/grades and /me/schedule. */
export function toStudentCourses(enrollments, grades, meetings) {
  const averages = averageByCourse(grades);
  return enrollments
    .filter((e) => e.status === 'enrolled' || e.status === 'waitlisted')
    .map((e, i) => ({
      ...courseCard(i, e.course.code, e.course.title, e.course.creditHours),
      // The course's database id, for API calls that take one (the card's `id` is its code).
      courseUuid: e.course.id,
      teacher: teachersOf(meetings, e.course.code, ['lecture']) || '—',
      ta: teachersOf(meetings, e.course.code, ['lab', 'tutorial']) || '—',
      grade: averages.get(e.course.code) ?? null,
      section: e.sections.map((s) => s.code).join(', ') || '—',
      enrolled: null,
      capacity: null,
      status: e.status,
      waitlistPosition: e.waitlistPosition,
    }));
}

/**
 * The course cards with each one's attendance percentage from the analytics summary (/analytics
 * `courses`, matched by course code). Courses with no attendance records keep `null`.
 */
export function withCourseAttendance(courses, summary) {
  const byCode = new Map((summary ?? []).filter((row) => row.attendance != null).map((row) => [row.code, row.attendance]));
  return (courses ?? []).map((course) => (byCode.has(course.id) ? { ...course, attendance: byCode.get(course.id) } : course));
}

/** A teacher's courses: the sections from /me/teaching, grouped by course. */
export function toStaffCourses(sections, teacherName) {
  const byCode = new Map();
  for (const s of sections) {
    const course = byCode.get(s.course.code) ?? { ...s.course, sections: [], students: 0, capacity: 0, open: false };
    course.sections.push(s.code);
    course.students += s.students;
    if (s.capacity === null) course.open = true;
    else course.capacity += s.capacity;
    byCode.set(s.course.code, course);
  }
  return [...byCode.values()].map((c, i) => ({
    ...courseCard(i, c.code, c.title, c.creditHours),
    teacher: teacherName,
    ta: '—',
    grade: null,
    section: c.sections.join(', '),
    enrolled: c.students,
    capacity: c.open ? null : c.capacity,
  }));
}

/** The signed-in person's profile, in the profile shape the pages use; unknown fields are empty. */
export function toProfile(me, role) {
  const base = {
    id: '',
    name: me.displayName,
    nameAr: me.displayName,
    email: me.email,
    phone: '',
    university: me.tenant.name,
  };
  if (role === 'Administrator') {
    return {
      ...base,
      office: me.tenant.name,
      officeAr: me.tenant.name,
      title: '',
      titleAr: '',
      department: me.tenant.name,
      departmentAr: me.tenant.name,
      campusScope: me.tenant.name,
      campusScopeAr: me.tenant.name,
      officeRoom: '',
      officeRoomAr: '',
      officeHoursNote: '',
      officeHoursNoteAr: '',
    };
  }
  if (role === 'Academic Staff') {
    return { ...base, department: me.tenant.name, departmentAr: me.tenant.name, rank: '', rankAr: '', officeRoom: '', officeRoomAr: '', officeHoursNote: '', officeHoursNoteAr: '', advisorRole: '', advisorRoleAr: '' };
  }
  return { ...base, programme: me.tenant.name, programmeAr: me.tenant.name, year: '', yearAr: '', advisor: '', advisorAr: '', standing: '', standingAr: '' };
}

/**
 * Whether students can register in the term at `now`: from the moment registration opens until
 * add/drop ends (or, with no add/drop date, until registration closes), both inclusive. A term with
 * no opening time is never open.
 */
export function isRegistrationOpen(term, now = new Date()) {
  if (term.registrationOpensAt === null) return false;
  const time = now.getTime();
  if (time < Date.parse(term.registrationOpensAt)) return false;
  const end = term.addDropEndsAt ?? term.registrationClosesAt;
  return end === null || time <= Date.parse(end);
}

/** The term whose registration window contains `now`, else the first term, else undefined. */
export function pickDefaultTerm(terms, now = new Date()) {
  return terms.find((term) => isRegistrationOpen(term, now)) ?? terms[0];
}

/** Catalogue sections grouped by course, in the order the API listed them. */
export function groupSectionsByCourse(sections) {
  const byCode = new Map();
  for (const section of sections) {
    const group = byCode.get(section.course.code) ?? { ...section.course, sections: [] };
    group.sections.push(section);
    byCode.set(section.course.code, group);
  }
  return [...byCode.values()];
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const pad2 = (n) => String(n).padStart(2, '0');

/** "Dec 16" for a YYYY-MM-DD date, read as a calendar date so no time zone moves it. */
function shortDate(isoDate) {
  const [, month, day] = isoDate.slice(0, 10).split('-').map(Number);
  return `${MONTHS[month - 1]} ${day}`;
}

/** final_exam → "Final exam". */
function kindLabel(kind) {
  return capitalize(kind.replaceAll('_', ' '));
}

/**
 * /me/overview's upcoming exams and academic dates as dashboard calendar events, in the shape the
 * dashboard's sample events use. Exam times are shown in the viewer's time zone.
 */
export function toOverviewEvents(overview, today = new Date()) {
  if (!overview) return [];
  const todayIso = `${today.getFullYear()}-${pad2(today.getMonth() + 1)}-${pad2(today.getDate())}`;
  const exams = overview.upcomingExams.map((exam) => {
    const starts = new Date(exam.startsAt);
    const date = `${starts.getFullYear()}-${pad2(starts.getMonth() + 1)}-${pad2(starts.getDate())}`;
    const where = [exam.room, exam.building].filter(Boolean).join(' · ');
    return {
      id: `exam-${exam.id}`,
      date,
      dateLabel: shortDate(date),
      category: 'Exams & Quizzes',
      status: 'Scheduled',
      title: `${exam.courseCode} · ${exam.title || exam.courseTitle}`,
      meta: [
        `${pad2(starts.getHours())}:${pad2(starts.getMinutes())}`,
        where,
        exam.seat ? `Seat ${exam.seat}` : '',
      ].filter(Boolean).join(' · '),
      targetPage: 'schedule',
      live: true,
    };
  });
  const dates = overview.academicDates.map((event) => ({
    id: `date-${event.id}`,
    date: event.startsOn,
    dateLabel:
      event.endsOn !== event.startsOn
        ? `${shortDate(event.startsOn)} – ${shortDate(event.endsOn)}`
        : shortDate(event.startsOn),
    category: 'Milestones',
    status: event.startsOn <= todayIso ? 'Open' : 'Upcoming',
    title: event.title,
    meta: [kindLabel(event.kind), event.location].filter(Boolean).join(' · '),
    targetPage: 'schedule',
    live: true,
  }));
  return [...exams, ...dates];
}

/** The most recent cumulative GPA in /me/gpa's records (oldest first), or null if there is none. */
export function latestCumulativeGpa(records) {
  const withGpa = (records ?? []).filter((record) => record.cumulativeGpa !== null);
  return withGpa.length > 0 ? withGpa[withGpa.length - 1].cumulativeGpa : null;
}
