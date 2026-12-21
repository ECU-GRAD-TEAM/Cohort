import { beforeAll, afterAll, it, expect } from 'vitest';
import { createTestApp } from './support/app.ts';

let t: Awaited<ReturnType<typeof createTestApp>>;
beforeAll(async () => { t = await createTestApp(); });
afterAll(async () => { await t.close(); });

it('requires authentication for assigned teaching sections, preparation drafts and question analysis', async () => {
  const id = '00000000-0000-4000-8000-000000000003';
  const responses = await Promise.all([
    t.app.inject({ method: 'GET', url: '/teaching-staff-ai/sections' }),
    t.app.inject({ method: 'GET', url: '/teaching-staff-ai/teaching-preparations' }),
    t.app.inject({ method: 'POST', url: '/teaching-staff-ai/teaching-preparation', payload: { sectionId: id, topic: 'Cell structure' } }),
    t.app.inject({ method: 'POST', url: '/teaching-staff-ai/frequent-questions', payload: { sectionId: id } }),
    t.app.inject({ method: 'PATCH', url: `/teaching-staff-ai/teaching-preparations/${id}`, payload: { status: 'archived' } }),
  ]);
  expect(responses.map((response) => response.statusCode)).toEqual([401, 401, 401, 401, 401]);
});

it('rejects malformed preparation, question-analysis and draft-update payloads before database access', async () => {
  const token = await t.tokenFor('00000000-0000-4000-8000-000000000002');
  const headers = { authorization: `Bearer ${token}` };
  const invalidPreparation = await t.app.inject({ method: 'POST', url: '/teaching-staff-ai/teaching-preparation', headers,
    payload: { sectionId: 'bad', topic: 'x', durationMinutes: 5, language: 'fr' } });
  const invalidQuestions = await t.app.inject({ method: 'POST', url: '/teaching-staff-ai/frequent-questions', headers,
    payload: { sectionId: 'bad', language: 'fr' } });
  const invalidDraft = await t.app.inject({ method: 'PATCH', url: '/teaching-staff-ai/teaching-preparations/00000000-0000-4000-8000-000000000003', headers,
    payload: { status: 'published' } });
  expect(invalidPreparation.statusCode).toBe(400);
  expect(invalidQuestions.statusCode).toBe(400);
  expect(invalidDraft.statusCode).toBe(400);
});
