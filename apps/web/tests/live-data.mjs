// Checks that API answers become the shapes the pages read. Run with: node tests/live-data.mjs
import assert from 'node:assert/strict';
import {
  dateInWeek,
  groupSectionsByCourse,
  latestCumulativeGpa,
  pickDefaultTerm,
  toOverviewEvents,
  toProfile,
  toScheduleItems,
  toStaffCourses,
  toStudentCourses,
  withCourseAttendance,
  workspaceRole,
} from '../src/lib/liveData.js';

let passed = 0;
const check = (name, fn) => {
  fn();
  passed += 1;
};

const me = (roles, userType = 'non_staff') => ({
  id: '00000000-0000-4000-8000-000000000001',
  email: 'sara@ecu.edu.eg',
  userType,
  displayName: 'Sara Student',
  tenant: { id: '00000000-0000-4000-8000-0000000000aa', name: 'Egyptian Chinese University' },
  roles,
});

check('admins see the administrator workspace, students the student one, other staff the staff one', () => {
  assert.equal(workspaceRole(me(['administrator'], 'staff')), 'Administrator');
  assert.equal(workspaceRole(me(['undergraduate'])), 'Student');
  assert.equal(workspaceRole(me(['postgraduate'])), 'Student');
  assert.equal(workspaceRole(me(['instructor'], 'staff')), 'Academic Staff');
  assert.equal(workspaceRole(me(['it_officer'], 'staff')), 'Academic Staff');
  assert.equal(workspaceRole(me([], 'non_staff')), 'Student');
  assert.equal(workspaceRole(me(['undergraduate', 'teaching_assistant'], 'staff')), 'Student');
});

check('dateInWeek finds the weekday in the same Sunday-first week', () => {
  const wednesday = new Date(2026, 10, 18); // Wed 18 Nov 2026
  assert.equal(dateInWeek(7, wednesday), '2026-11-15');
  assert.equal(dateInWeek(1, wednesday), '2026-11-16');
  assert.equal(dateInWeek(3, wednesday), '2026-11-18');
  assert.equal(dateInWeek(6, wednesday), '2026-11-21');
});

const meeting = (over = {}) => ({
  id: 'm1',
  type: 'lecture',
  weekday: 7,
  startsAt: '09:00',
  endsAt: '10:30',
  room: '101',
  building: 'Main Building',
  course: { code: 'CS101', title: 'Programming I' },
  section: { id: 's1', code: 'L1' },
  instructors: ['Tariq Teacher'],
  role: 'student',
  ...over,
});

check('meetings become timetable slots', () => {
  const [slot] = toScheduleItems([meeting()], new Date(2026, 10, 18));
  assert.deepEqual(slot, {
    id: 'm1',
    courseCode: 'CS101',
    courseName: 'Programming I',
    courseNameAr: 'Programming I',
    sectionCode: 'L1',
    type: 'Lecture',
    day: 'Sun',
    date: '2026-11-15',
    start: '09:00',
    end: '10:30',
    duration: '90 min',
    lecturer: 'Tariq Teacher',
    location: '101 · Main Building',
    buildingId: null,
    enrolled: null,
    forStudent: true,
    forStaff: false,
  });
  const order = toScheduleItems([meeting({ id: 'mon', weekday: 1 }), meeting({ id: 'sun', weekday: 7 })]);
  assert.deepEqual(order.map((s) => s.id), ['sun', 'mon']);
  const [bare] = toScheduleItems([meeting({ room: null, building: null, instructors: [], role: 'teacher' })]);
  assert.equal(bare.location, '—');
  assert.equal(bare.lecturer, '—');
  assert.equal(bare.forStaff, true);
});

check('a student sees current courses with teachers, sections and average grade', () => {
  const enrollment = (code, status, sections = [{ id: 's1', code: 'L1' }]) => ({
    id: code,
    termId: 't1',
    status,
    waitlistPosition: status === 'waitlisted' ? 2 : null,
    course: { id: `${code}-uuid`, code, title: `${code} title`, creditHours: 3 },
    sections,
  });
  const courses = toStudentCourses(
    [enrollment('CS101', 'enrolled'), enrollment('CS201', 'waitlisted', []), enrollment('MA101', 'dropped'), enrollment('PH101', 'completed')],
    [
      { course: { code: 'CS101' }, score: 30, maxScore: 40 },
      { course: { code: 'CS101' }, score: 9, maxScore: 10 },
    ],
    [meeting(), meeting({ id: 'm2', type: 'lab', instructors: ['Lina TA'] })],
  );
  assert.deepEqual(courses.map((c) => c.id), ['CS101', 'CS201']);
  // The database id travels separately: the card's `id` is the course code.
  assert.deepEqual(courses.map((c) => c.courseUuid), ['CS101-uuid', 'CS201-uuid']);
  assert.equal(courses[0].grade, 83);
  assert.equal(courses[0].teacher, 'Tariq Teacher');
  assert.equal(courses[0].ta, 'Lina TA');
  assert.equal(courses[0].section, 'L1');
  assert.equal(courses[1].grade, null);
  assert.equal(courses[1].section, '—');
  assert.equal(courses[1].waitlistPosition, 2);
  assert.equal(courses[0].progress, null);
  assert.equal(courses[0].attendance, null);
});

check('a teacher sees one card per course, with students and capacity summed across sections', () => {
  const section = (code, courseCode, students, capacity) => ({
    id: `${courseCode}-${code}`,
    code,
    kind: 'lecture',
    capacity,
    termId: 't1',
    course: { code: courseCode, title: `${courseCode} title`, creditHours: 3 },
    students,
  });
  const courses = toStaffCourses(
    [section('L1', 'CS101', 20, 30), section('L2', 'CS101', 5, 30), section('L1', 'CS201', 7, null)],
    'Tariq Teacher',
  );
  assert.deepEqual(
    courses.map((c) => [c.id, c.section, c.enrolled, c.capacity, c.teacher]),
    [
      ['CS101', 'L1, L2', 25, 60, 'Tariq Teacher'],
      ['CS201', 'L1', 7, null, 'Tariq Teacher'],
    ],
  );
});

check('the profile carries the real name, email and university, and nothing invented', () => {
  const profile = toProfile(me(['undergraduate']), 'Student');
  assert.equal(profile.name, 'Sara Student');
  assert.equal(profile.email, 'sara@ecu.edu.eg');
  assert.equal(profile.programme, 'Egyptian Chinese University');
  assert.equal(profile.advisor, '');
  assert.equal(profile.phone, '');

  const adminProfile = toProfile(me(['administrator'], 'staff'), 'Administrator');
  assert.equal(adminProfile.name, 'Sara Student');
  assert.equal(adminProfile.email, 'sara@ecu.edu.eg');
  assert.equal(adminProfile.university, 'Egyptian Chinese University');
  assert.equal(adminProfile.office, 'Egyptian Chinese University');
});

check('the default term is the one open for registration, else the first', () => {
  const term = (id, opens, closes, addDrop = null) => ({
    id,
    registrationOpensAt: opens,
    registrationClosesAt: closes,
    addDropEndsAt: addDrop,
  });
  const now = new Date('2026-11-17T10:00:00Z');
  const past = term('past', '2026-01-01T00:00:00Z', '2026-02-01T00:00:00Z');
  const open = term('open', '2026-11-01T00:00:00Z', '2026-11-10T00:00:00Z', '2026-11-30T00:00:00Z');
  const unset = term('unset', null, null);
  assert.equal(pickDefaultTerm([past, open, unset], now).id, 'open');
  assert.equal(pickDefaultTerm([past, unset], now).id, 'past');
  assert.equal(pickDefaultTerm([], now), undefined);
});

check('catalogue sections are grouped by course', () => {
  const section = (id, code) => ({ id, code: 'L1', course: { id: code, code, title: code, creditHours: 3 } });
  const groups = groupSectionsByCourse([section('a', 'CS101'), section('b', 'MA101'), section('c', 'CS101')]);
  assert.deepEqual(groups.map((g) => [g.code, g.sections.map((s) => s.id)]), [
    ['CS101', ['a', 'c']],
    ['MA101', ['b']],
  ]);
});

check('overview exams and academic dates become calendar events', () => {
  const today = new Date(2026, 11, 16); // Wed 16 Dec 2026
  const starts = new Date(2027, 0, 10, 9, 0); // local time, so the test runs in any time zone
  const events = toOverviewEvents(
    {
      upcomingExams: [{ id: 'e1', courseCode: 'CS101', courseTitle: 'Programming I', title: null,
        startsAt: starts.toISOString(), endsAt: starts.toISOString(), room: '101', building: 'Main', seat: 'A12' }],
      academicDates: [
        { id: 'd1', title: 'Final exams', kind: 'final_exam', startsOn: '2027-01-10', endsOn: '2027-01-20', location: null },
        { id: 'd2', title: 'Add/drop', kind: 'add_drop', startsOn: '2026-12-14', endsOn: '2026-12-16', location: 'Registrar' },
      ],
    },
    today,
  );
  assert.deepEqual(events.map((e) => [e.category, e.date, e.dateLabel, e.status, e.title, e.meta]), [
    ['Exams & Quizzes', '2027-01-10', 'Jan 10', 'Scheduled', 'CS101 · Programming I', '09:00 · 101 · Main · Seat A12'],
    ['Milestones', '2027-01-10', 'Jan 10 – Jan 20', 'Upcoming', 'Final exams', 'Final exam'],
    ['Milestones', '2026-12-14', 'Dec 14 – Dec 16', 'Open', 'Add/drop', 'Add drop · Registrar'],
  ]);
  assert.deepEqual(toOverviewEvents(null), []);
});

check('the latest cumulative GPA is the last record that has one', () => {
  const record = (cumulativeGpa) => ({ cumulativeGpa });
  assert.equal(latestCumulativeGpa([record(3.1), record(3.4), record(null)]), 3.4);
  assert.equal(latestCumulativeGpa([]), null);
  assert.equal(latestCumulativeGpa(undefined), null);
});

check('each course takes its attendance percentage from the analytics summary', () => {
  const courses = [{ id: 'SET 411', attendance: null }, { id: 'SET 472', attendance: null }, { id: 'SET 497', attendance: null }];
  const summary = [
    { code: 'SET 472', attendance: 77.27 },
    { code: 'SET 411', attendance: 90.91 },
    { code: 'CS 101', attendance: 60 },
  ];
  assert.deepEqual(withCourseAttendance(courses, summary).map((c) => [c.id, c.attendance]), [
    ['SET 411', 90.91],
    ['SET 472', 77.27],
    ['SET 497', null],
  ]);
  assert.deepEqual(withCourseAttendance(courses, undefined), courses);
  assert.deepEqual(withCourseAttendance(undefined, summary), []);
});

console.log(`${passed} live-data checks passed.`);
