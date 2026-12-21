import { beforeAll, afterAll, it, expect } from 'vitest';
import { createTestApp } from './support/app.ts';

let t: Awaited<ReturnType<typeof createTestApp>>;
beforeAll(async () => { t = await createTestApp(); });
afterAll(async () => { await t.close(); });

const validSettings = {
  name: 'Example University', countryCode: 'EG', defaultLocale: 'ar-EG', timezone: 'Africa/Cairo',
  minGroupSize: 10, maxCreditsPerTerm: 21,
};

it('requires authentication to read university settings', async () => {
  const response = await t.app.inject({ method: 'GET', url: '/admin/tenant-settings' });
  expect(response.statusCode).toBe(401);
});

it('requires authentication to update university settings', async () => {
  const response = await t.app.inject({ method: 'PATCH', url: '/admin/tenant-settings', payload: validSettings });
  expect(response.statusCode).toBe(401);
});

it('rejects invalid time zones, locale tags and privacy thresholds before database access', async () => {
  const token = await t.tokenFor('00000000-0000-4000-8000-000000000002');
  const invalidZone = await t.app.inject({ method: 'PATCH', url: '/admin/tenant-settings', headers: { authorization: `Bearer ${token}` }, payload: { ...validSettings, timezone: 'Not/A_Timezone' } });
  const invalidLocale = await t.app.inject({ method: 'PATCH', url: '/admin/tenant-settings', headers: { authorization: `Bearer ${token}` }, payload: { ...validSettings, defaultLocale: 'not a locale' } });
  const unsafeGroup = await t.app.inject({ method: 'PATCH', url: '/admin/tenant-settings', headers: { authorization: `Bearer ${token}` }, payload: { ...validSettings, minGroupSize: 2 } });
  expect(invalidZone.statusCode).toBe(400);
  expect(invalidLocale.statusCode).toBe(400);
  expect(unsafeGroup.statusCode).toBe(400);
});
