import { beforeAll, afterAll, it, expect } from 'vitest';
import { createTestApp } from './support/app.ts';

let t: Awaited<ReturnType<typeof createTestApp>>;
beforeAll(async () => { t = await createTestApp(); });
afterAll(async () => { await t.close(); });

it('requires authentication for student support ticket reads, creation and replies', async () => {
  const id = '00000000-0000-4000-8000-000000000003';
  const responses = await Promise.all([
    t.app.inject({ method: 'GET', url: '/me/support-tickets' }),
    t.app.inject({ method: 'GET', url: `/me/support-tickets/${id}/comments` }),
    t.app.inject({ method: 'POST', url: '/me/support-tickets', payload: { kind: 'request', category: 'General', subject: 'Help please', description: 'I need some assistance.' } }),
    t.app.inject({ method: 'POST', url: `/me/support-tickets/${id}/comments`, payload: { body: 'Please help.' } }),
  ]);
  expect(responses.map((response) => response.statusCode)).toEqual([401, 401, 401, 401]);
});

it('rejects malformed ticket creation and replies before database access', async () => {
  const token = await t.tokenFor('00000000-0000-4000-8000-000000000002');
  const headers = { authorization: `Bearer ${token}` };
  const invalidTicket = await t.app.inject({ method: 'POST', url: '/me/support-tickets', headers, payload: { kind: 'approved', category: 'General', subject: 'Help please', description: 'I need some assistance.' } });
  const invalidId = await t.app.inject({ method: 'POST', url: '/me/support-tickets/not-a-uuid/comments', headers, payload: { body: 'A reply' } });
  const emptyReply = await t.app.inject({ method: 'POST', url: '/me/support-tickets/00000000-0000-4000-8000-000000000003/comments', headers, payload: { body: '   ' } });
  expect(invalidTicket.statusCode).toBe(400);
  expect(invalidId.statusCode).toBe(400);
  expect(emptyReply.statusCode).toBe(400);
});
