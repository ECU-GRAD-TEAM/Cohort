import { beforeAll, afterAll, it, expect } from 'vitest';
import { createTestApp } from './support/app.ts';

let t: Awaited<ReturnType<typeof createTestApp>>;
beforeAll(async () => { t = await createTestApp(); });
afterAll(async () => { await t.close(); });

it('requires authentication to read registrar enrolments', async () => {
  const response = await t.app.inject({ method: 'GET', url: '/admin/enrollments' });
  expect(response.statusCode).toBe(401);
});

it('requires authentication to change an enrolment', async () => {
  const response = await t.app.inject({ method: 'PATCH', url: '/admin/enrollments/00000000-0000-4000-8000-000000000003', payload: { status: 'withdrawn' } });
  expect(response.statusCode).toBe(401);
});

it('rejects malformed enrolment identifiers and unsupported lifecycle transitions before database access', async () => {
  const token = await t.tokenFor('00000000-0000-4000-8000-000000000002');
  const invalidId = await t.app.inject({ method: 'PATCH', url: '/admin/enrollments/not-a-uuid', headers: { authorization: `Bearer ${token}` }, payload: { status: 'withdrawn' } });
  const invalidStatus = await t.app.inject({ method: 'PATCH', url: '/admin/enrollments/00000000-0000-4000-8000-000000000003', headers: { authorization: `Bearer ${token}` }, payload: { status: 'completed' } });
  expect(invalidId.statusCode).toBe(400);
  expect(invalidStatus.statusCode).toBe(400);
});
