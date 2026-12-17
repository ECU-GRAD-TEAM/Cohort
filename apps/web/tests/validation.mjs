import assert from 'node:assert/strict';
import { validateRecord, validateCourseRegistration, parseCSV } from '../src/utils/validation.js';
import { escapeCsvCell, buildSafeCsvContent } from '../src/utils/exportCsv.js';
import { COURSE_CATALOG, INITIAL_SEED } from '../src/data/seedData.js';

const mockDb = {
  users: [{ id: 'u1', email: 'alex@example.edu' }],
  timetable: [
    {
      id: 't1',
      status: 'Published',
      date: '2026-10-28',
      start: '09:00',
      end: '10:15',
      room: 'Engineering 101',
      teacher: 'Michael Tan',
      course: 'CS201',
    },
  ],
};

assert.match(validateRecord('users', { email: 'ALEX@example.edu' }, null, mockDb), /already exists/);
assert.match(validateRecord('offerings', { enrolled: 46, capacity: 45 }, null, mockDb), /exceed/);
assert.match(
  validateRecord('offerings', { code: 'CS201', prerequisite: 'CS201' }, null, mockDb),
  /own prerequisite/
);

const lesson = {
  date: '2026-10-28',
  start: '09:30',
  end: '10:30',
  room: 'Engineering 101',
  teacher: 'Other',
  course: 'CS305',
  capacity: 50,
  seats: 42,
  status: 'Draft',
};

assert.match(validateRecord('timetable', lesson, null, mockDb), /Schedule conflict/);
assert.equal(validateRecord('timetable', { ...lesson, start: '10:15', end: '11:15' }, null, mockDb), '');
assert.match(validateRecord('timetable', { ...lesson, seats: 51 }, null, mockDb), /capacity/);
assert.match(validateRecord('incidents', { status: 'Resolved', notes: 'done' }, null, mockDb), /notes/);
assert.match(
  validateRecord('questions', { type: 'Multiple choice', options: 'A\nB', answer: '2' }, null, mockDb),
  /valid/
);
assert.equal(
  validateRecord('questions', { type: 'Multiple choice', options: 'A\nB', answer: '1' }, null, mockDb),
  ''
);

// Cohort native MCQ / True-False / Match validation without mutating frozen objects
const frozenTf = Object.freeze({ type: 'True/False', answer: 0 });
assert.equal(validateRecord('questions', frozenTf, null, mockDb), '');
for (const q of INITIAL_SEED.quizzes[0].questions) {
  assert.equal(validateRecord('questions', q), '', `Seeded quiz question ${q.id} failed validation`);
}

assert.deepEqual(
  parseCSV('\uFEFFname,email\r\n"Alex, C",alex@example.edu\r\n'),
  [
    ['name', 'email'],
    ['Alex, C', 'alex@example.edu'],
  ]
);
assert.throws(() => parseCSV('name\n"broken'), /unclosed/);

// OWASP CSV formula injection sanitization
assert.equal(escapeCsvCell('=CMD|calc!A0'), `"'=CMD|calc!A0"`);
assert.equal(escapeCsvCell('+SUM(A1:A2)'), `"'+SUM(A1:A2)"`);
assert.match(buildSafeCsvContent(['Col'], [['=1+1']]), /"'=1\+1"/);

// Course registration rules (7-course cap, time clashes, student scoping & Rejected exclusion)
const sevenCourses = Array.from({ length: 7 }, (_, i) => ({
  courseCode: `C${i + 1}`,
  status: 'Approved',
  slots: [],
}));
assert.match(
  validateCourseRegistration({
    offering: { code: 'CS401', prerequisite: '' },
    existingRegistrations: sevenCourses,
  }),
  /maximum of 7 courses/
);
assert.match(
  validateCourseRegistration({
    offering: { code: 'CS350', prerequisite: 'CS201' },
    existingRegistrations: [],
    completedPrerequisites: ['CS101'],
  }),
  /Missing prerequisite/
);
assert.match(
  validateCourseRegistration({
    offering: { code: 'CS320', prerequisite: '' },
    selectedSlots: [{ courseCode: 'CS320', type: 'Lecture', day: 'Mon', start: '09:30', end: '10:30' }],
    existingRegistrations: [
      {
        courseCode: 'CS201',
        status: 'Approved',
        slots: [{ courseCode: 'CS201', type: 'Lecture', day: 'Mon', start: '09:00', end: '10:15' }],
      },
    ],
  }),
  /Time clash/
);

// Alex Chen (ST-809224) can register for CS330 against real COURSE_CATALOG and INITIAL_SEED.registrations
const cs330 = COURSE_CATALOG.find((c) => c.code === 'CS330');
assert.equal(
  validateCourseRegistration({
    offering: cs330,
    selectedSlots: [
      { courseCode: 'CS330', type: 'Lecture', ...cs330.lectures[0] },
      { courseCode: 'CS330', type: 'Lab', ...cs330.labs[0] },
      { courseCode: 'CS330', type: 'Section', ...cs330.sections[0] },
    ],
    existingRegistrations: INITIAL_SEED.registrations,
    completedPrerequisites: ['CS201'],
    studentId: 'ST-809224',
  }),
  ''
);

// Rejected registration must not block re-registration
assert.equal(
  validateCourseRegistration({
    offering: { code: 'CS320', prerequisite: '' },
    selectedSlots: [{ courseCode: 'CS320', type: 'Lecture', day: 'Mon', start: '09:30', end: '10:30' }],
    existingRegistrations: [
      {
        studentId: 'ST-809224',
        courseCode: 'CS320',
        status: 'Rejected',
        slots: [{ courseCode: 'CS320', type: 'Lecture', day: 'Mon', start: '09:30', end: '10:30' }],
      },
    ],
    studentId: 'ST-809224',
  }),
  ''
);

// Seed Integrity Checks across Student, Academic Staff, Administrator, Question Types & Chat Channels
const seededQuestionTypes = new Set(
  [...INITIAL_SEED.assignments, ...INITIAL_SEED.quizzes]
    .flatMap((item) => item.questions || [])
    .map((q) => q.type)
);
for (const expectedType of ['MCQ', 'True/False', 'Written', 'Match', 'Fill in the blanks']) {
  assert.ok(seededQuestionTypes.has(expectedType), `Missing seeded question type: ${expectedType}`);
}

assert.ok(
  INITIAL_SEED.profiles.Student &&
    INITIAL_SEED.profiles['Academic Staff'] &&
    INITIAL_SEED.profiles.Administrator,
  'All 3 role profiles must exist'
);
assert.ok(
  INITIAL_SEED.prefs.Student &&
    INITIAL_SEED.prefs['Academic Staff'] &&
    INITIAL_SEED.prefs.Administrator,
  'All 3 role prefs must exist'
);
assert.ok(INITIAL_SEED.directoryUsers.length >= 6, 'Admin directoryUsers must be seeded');
assert.ok(INITIAL_SEED.departments.length >= 5, 'Departments must be seeded');
assert.ok(INITIAL_SEED.regulations.length >= 3, 'Regulations must be seeded');
assert.ok(INITIAL_SEED.supportTickets.length >= 2, 'Support tickets must be seeded');
assert.ok(INITIAL_SEED.auditLog.length >= 3, 'Audit log entries must be seeded');
assert.ok(INITIAL_SEED.aiGovernance && typeof INITIAL_SEED.aiGovernance.monthlyBudgetUsd === 'number');
assert.ok(INITIAL_SEED.schedule.some((s) => s.forStudent), 'Student schedule entries must exist');
assert.ok(INITIAL_SEED.schedule.some((s) => s.forStaff), 'Academic Staff schedule entries must exist');

for (const threadKey of Object.keys(INITIAL_SEED.chatThreads)) {
  assert.ok(
    Array.isArray(INITIAL_SEED.chatThreads[threadKey]) && INITIAL_SEED.chatThreads[threadKey].length > 0,
    `Missing chat thread seed: ${threadKey}`
  );
}

console.log(
  'All validation assertions passed: 3-role profiles/prefs, Admin institutional seed, non-clash CS330 registration, CSV injection sanitization, all 5 interactive question types, and multi-channel chat threads.'
);
