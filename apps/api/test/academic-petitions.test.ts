import { beforeAll, afterAll, it, expect } from 'vitest';
import { createTestApp } from './support/app.ts';

let t: Awaited<ReturnType<typeof createTestApp>>;
beforeAll(async () => { t = await createTestApp(); });
afterAll(async () => { await t.close(); });

it('requires authentication for student and administrator petition workflows', async () => {
  const id = '00000000-0000-4000-8000-000000000003';
  const responses = await Promise.all([
    t.app.inject({ method: 'GET', url: '/me/petitions' }),
    t.app.inject({ method: 'POST', url: '/me/petitions', payload: { type: 'grade_review', detail: 'Please review my result.' } }),
    t.app.inject({ method: 'GET', url: '/admin/petitions' }),
    t.app.inject({ method: 'PATCH', url: `/admin/petitions/${id}`, payload: { status: 'approved' } }),
    t.app.inject({ method: 'POST', url: `/admin/petitions/${id}/notes`, payload: { body: 'Reviewed.' } }),
  ]);
  expect(responses.map((response) => response.statusCode)).toEqual([401, 401, 401, 401, 401]);
});

it('rejects invalid petition types, statuses, identifiers and empty staff notes before database access', async () => {
  const token = await t.tokenFor('00000000-0000-4000-8000-000000000002');
  const headers = { authorization: `Bearer ${token}` };
  const invalidType = await t.app.inject({ method: 'POST', url: '/me/petitions', headers, payload: { type: 'appeal_everything', detail: 'Please review my result.' } });
  const invalidStatus = await t.app.inject({ method: 'PATCH', url: '/admin/petitions/00000000-0000-4000-8000-000000000003', headers, payload: { status: 'published' } });
  const invalidId = await t.app.inject({ method: 'POST', url: '/admin/petitions/not-a-uuid/notes', headers, payload: { body: 'A note' } });
  const emptyNote = await t.app.inject({ method: 'POST', url: '/admin/petitions/00000000-0000-4000-8000-000000000003/notes', headers, payload: { body: '   ' } });
  expect(invalidType.statusCode).toBe(400);
  expect(invalidStatus.statusCode).toBe(400);
  expect(invalidId.statusCode).toBe(400);
  expect(emptyNote.statusCode).toBe(400);
});
