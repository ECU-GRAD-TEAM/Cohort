/**
 * Business-rule validation and CSV parsing utilities for Cohort LMS.
 */

export function toMinutes(timeStr) {
  const [h, m] = String(timeStr || '00:00').split(':').map(Number);
  return (Number.isFinite(h) ? h : 0) * 60 + (Number.isFinite(m) ? m : 0);
}

export function validateRecord(kind, r, old = null, db = { users: [], timetable: [] }) {
  if (!r || typeof r !== 'object') {
    return 'Invalid record.';
  }
  if (r.end && r.start && toMinutes(r.end) <= toMinutes(r.start)) {
    return 'End must be after start.';
  }
  if (
    kind === 'users' &&
    (db.users || []).some(
      (u) => u.id !== old?.id && String(u.email || '').toLowerCase() === String(r.email || '').toLowerCase()
    )
  ) {
    return 'This email already exists in the local directory.';
  }
  if (kind === 'offerings' && Number(r.enrolled) > Number(r.capacity)) {
    return 'Enrolled students cannot exceed section capacity.';
  }
  if (kind === 'offerings' && r.prerequisite && r.prerequisite === r.code) {
    return 'A course cannot be its own prerequisite.';
  }
  if (kind === 'timetable') {
    if (Number(r.seats) > Number(r.capacity)) {
      return 'Class size exceeds room capacity.';
    }
    const clash = (db.timetable || []).find(
      (t) =>
        t.id !== old?.id &&
        t.status !== 'Archived' &&
        r.status !== 'Archived' &&
        t.date === r.date &&
        toMinutes(r.start) < toMinutes(t.end) &&
        toMinutes(r.end) > toMinutes(t.start) &&
        (String(t.room || '').toLowerCase() === String(r.room || '').toLowerCase() ||
          String(t.teacher || '').toLowerCase() === String(r.teacher || '').toLowerCase() ||
          t.course === r.course)
    );
    if (clash) {
      return `Schedule conflict with ${clash.course}, ${clash.start}–${clash.end} in ${clash.room}. Choose another time, room or instructor.`;
    }
  }
  if (kind === 'incidents' && r.status === 'Resolved' && String(r.notes || '').trim().length < 10) {
    return 'Add meaningful resolution notes before resolving the incident.';
  }
  if (kind === 'questions') {
    if (['Multiple choice', 'MCQ', 'True / false', 'True/False'].includes(r.type)) {
      const isTF = r.type === 'True / false' || r.type === 'True/False';
      const opts = isTF
        ? ['True', 'False']
        : Array.isArray(r.options)
          ? r.options.map((o) => String(o).trim()).filter(Boolean)
          : String(r.options || '')
              .split('\n')
              .filter(Boolean);
      const ansIdx = Array.isArray(r.correctIndices) ? r.correctIndices[0] : r.answer;
      if (opts.length < 2 || !/^\d+$/.test(String(ansIdx)) || Number(ansIdx) >= opts.length) {
        return 'Add at least two options and a valid zero-based correct option index.';
      }
    }
    if (r.type === 'Matching' || r.type === 'Match') {
      const validPairs = Array.isArray(r.pairs)
        ? r.pairs.length > 0 &&
          r.pairs.every((p) => String(p?.left || '').trim() && String(p?.right || '').trim())
        : String(r.options || '')
            .split('\n')
            .filter(Boolean)
            .every((x) => x.includes('=') && x.split('=').every((t) => t.trim()));
      if (!validPairs) {
        return 'Use one matching pair per line: left = right.';
      }
    }
  }
  return '';
}

export function validateCourseRegistration({
  offering,
  selectedSlots = [],
  existingRegistrations = [],
  completedPrerequisites = [],
  studentId = null,
}) {
  if (!offering) return 'Select a valid course offering.';
  const activeRegs = existingRegistrations.filter(
    (r) =>
      r.status !== 'Withdrawn' &&
      r.status !== 'Rejected' &&
      (!studentId || !r.studentId || r.studentId === studentId)
  );
  if (activeRegs.some((r) => r.courseCode === offering.code)) {
    return `${offering.code} is already in your registration list.`;
  }
  if (activeRegs.length >= 7) {
    return 'Registration limit reached: a maximum of 7 courses per term is allowed.';
  }
  if (offering.prerequisite && !completedPrerequisites.includes(offering.prerequisite)) {
    return `Missing prerequisite: ${offering.prerequisite} must be completed before registering for ${offering.code}.`;
  }
  // Check intra-selection clashes (Lecture vs Lab vs Section of same course)
  for (let i = 0; i < selectedSlots.length; i++) {
    for (let j = i + 1; j < selectedSlots.length; j++) {
      const a = selectedSlots[i];
      const b = selectedSlots[j];
      if (
        a.day === b.day &&
        toMinutes(a.start) < toMinutes(b.end) &&
        toMinutes(a.end) > toMinutes(b.start)
      ) {
        return `Selected ${a.type} and ${b.type} clash on ${a.day} (${a.start}–${a.end}).`;
      }
    }
  }
  // Check Lecture / Lab / Section time conflicts against already registered slots
  const registeredSlots = activeRegs.flatMap((r) => r.slots || []);

  for (const nextSlot of selectedSlots) {
    for (const prevSlot of registeredSlots) {
      if (
        nextSlot.day === prevSlot.day &&
        toMinutes(nextSlot.start) < toMinutes(prevSlot.end) &&
        toMinutes(nextSlot.end) > toMinutes(prevSlot.start)
      ) {
        return `Time clash on ${nextSlot.day} (${nextSlot.start}–${nextSlot.end}) with ${prevSlot.courseCode} ${prevSlot.type}.`;
      }
    }
  }
  return '';
}

export function parseCSV(text) {
  const cleanText = String(text ?? '').replace(/^\uFEFF/, '');
  const rows = [];
  let row = [];
  let v = '';
  let quoted = false;
  for (let i = 0; i < cleanText.length; i++) {
    const c = cleanText[i];
    if (c === '"') {
      if (quoted && cleanText[i + 1] === '"') {
        v += '"';
        i++;
      } else {
        quoted = !quoted;
      }
    } else if (c === ',' && !quoted) {
      row.push(v);
      v = '';
    } else if ((c === '\n' || c === '\r') && !quoted) {
      if (c === '\r' && cleanText[i + 1] === '\n') i++;
      row.push(v);
      if (row.some((cell) => cell.trim())) rows.push(row);
      row = [];
      v = '';
    } else {
      v += c;
    }
  }
  row.push(v);
  if (row.some((cell) => cell.trim())) rows.push(row);
  if (quoted) throw new Error('CSV contains an unclosed quoted field.');
  return rows;
}
