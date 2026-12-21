import { beforeAll, afterAll, it, expect } from 'vitest';
import { createTestApp } from './support/app.ts';

let t: Awaited<ReturnType<typeof createTestApp>>;
beforeAll(async () => { t = await createTestApp(); });
afterAll(async () => { await t.close(); });

it('requires authentication to read registrar enrolments', async () => {
  const response = await t.app.inject({ method: 'GET', url: '/admin/enrollments' });
  const options = await t.app.inject({ method: 'GET', url: '/admin/enrollment-options' });
  expect(response.statusCode).toBe(401);
  expect(options.statusCode).toBe(401);
});

it('requires authentication to change an enrolment', async () => {
  const response = await t.app.inject({ method: 'PATCH', url: '/admin/enrollments/00000000-0000-4000-8000-000000000003', payload: { status: 'withdrawn' } });
  const create = await t.app.inject({ method: 'POST', url: '/admin/enrollments', payload: { studentId: '00000000-0000-4000-8000-000000000002', offeringId: '00000000-0000-4000-8000-000000000003', sectionIds: ['00000000-0000-4000-8000-000000000004'] } });
  expect(response.statusCode).toBe(401);
  expect(create.statusCode).toBe(401);
});

it('rejects malformed enrolment identifiers and unsupported lifecycle transitions before database access', async () => {
  const token = await t.tokenFor('00000000-0000-4000-8000-000000000002');
  const invalidId = await t.app.inject({ method: 'PATCH', url: '/admin/enrollments/not-a-uuid', headers: { authorization: `Bearer ${token}` }, payload: { status: 'withdrawn' } });
  const invalidStatus = await t.app.inject({ method: 'PATCH', url: '/admin/enrollments/00000000-0000-4000-8000-000000000003', headers: { authorization: `Bearer ${token}` }, payload: { status: 'completed' } });
  expect(invalidId.statusCode).toBe(400);
  expect(invalidStatus.statusCode).toBe(400);
});


it('rejects malformed enrolment creation and duplicate section choices before database access', async () => {
  const token = await t.tokenFor('00000000-0000-4000-8000-000000000002');
  const headers = { authorization: `Bearer ${token}` };
  const invalidStudent = await t.app.inject({ method: 'POST', url: '/admin/enrollments', headers, payload: { studentId: 'bad', offeringId: '00000000-0000-4000-8000-000000000003', sectionIds: ['00000000-0000-4000-8000-000000000004'] } });
  const duplicateSections = await t.app.inject({ method: 'POST', url: '/admin/enrollments', headers, payload: { studentId: '00000000-0000-4000-8000-000000000002', offeringId: '00000000-0000-4000-8000-000000000003', sectionIds: ['00000000-0000-4000-8000-000000000004', '00000000-0000-4000-8000-000000000004'] } });
  expect(invalidStudent.statusCode).toBe(400);
  expect(duplicateSections.statusCode).toBe(400);
});
