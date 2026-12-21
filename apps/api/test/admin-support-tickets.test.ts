import { beforeAll, afterAll, it, expect } from 'vitest';
import { createTestApp } from './support/app.ts';

let t: Awaited<ReturnType<typeof createTestApp>>;
beforeAll(async () => { t = await createTestApp(); });
afterAll(async () => { await t.close(); });

it('requires authentication to read support tickets', async () => {
  const response = await t.app.inject({ method: 'GET', url: '/admin/support-tickets' });
  expect(response.statusCode).toBe(401);
});

it('requires authentication to update tickets and add internal comments', async () => {
  const id = '00000000-0000-4000-8000-000000000003';
  const update = await t.app.inject({ method: 'PATCH', url: `/admin/support-tickets/${id}`, payload: { status: 'resolved' } });
  const comment = await t.app.inject({ method: 'POST', url: `/admin/support-tickets/${id}/comments`, payload: { body: 'Reviewed', isInternal: true } });
  expect(update.statusCode).toBe(401);
  expect(comment.statusCode).toBe(401);
});

it('rejects invalid ticket status, malformed identifiers and empty comments before database access', async () => {
  const token = await t.tokenFor('00000000-0000-4000-8000-000000000002');
  const headers = { authorization: `Bearer ${token}` };
  const invalidStatus = await t.app.inject({ method: 'PATCH', url: '/admin/support-tickets/00000000-0000-4000-8000-000000000003', headers, payload: { status: 'approved' } });
  const invalidId = await t.app.inject({ method: 'POST', url: '/admin/support-tickets/not-a-uuid/comments', headers, payload: { body: 'A note' } });
  const emptyComment = await t.app.inject({ method: 'POST', url: '/admin/support-tickets/00000000-0000-4000-8000-000000000003/comments', headers, payload: { body: '   ' } });
  expect(invalidStatus.statusCode).toBe(400);
  expect(invalidId.statusCode).toBe(400);
  expect(emptyComment.statusCode).toBe(400);
});
