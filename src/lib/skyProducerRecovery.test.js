// @vitest-environment node
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { transformSync } from 'esbuild';
import { describe, expect, it, vi } from 'vitest';

// Exercise the actual Deno handler; only replace its runtime SDK import.
const source = readFileSync('base44/functions/generateHoroscopeReading/entry.ts', 'utf8')
  .replace(/^import \{ createClientFromRequest \} from 'npm:@base44\/sdk@[^']+';\r?\n/m, '');
const code = transformSync(source, { loader: 'ts', format: 'cjs' }).code;
const astro = { id: 'chart', user_id: 'owner', birth_time: '12:00', sun_sign: 'Libra',
  moon_sign: 'Taurus', rising_sign: 'Cancer', mercury_sign: 'Libra' };

function harness({ profiles = [astro], readings = [], profileError, readingError,
  user = { id: 'owner' }, consents = [], consentError } = {}) {
  const entity = (value, error) => ({
    filter: error ? vi.fn().mockRejectedValue(error) : vi.fn().mockResolvedValue(value),
    create: vi.fn().mockImplementation(async (row) => ({ id: 'new-reading', ...row })),
    update: vi.fn().mockImplementation(async (id, row) => ({ id, ...row })),
  });
  const entities = {
    AstroProfile: entity(profiles, profileError),
    HoroscopeReading: entity(readings, readingError),
    UserProfile: entity(consents, consentError), UserPreferences: entity([]),
  };
  const fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => ({
    choices: [{ message: { content: '{"headline":"Mock reading","narrative":"Mock only"}' } }],
  }) });
  let handler;
  runInNewContext(code, {
    createClientFromRequest: () => ({ auth: { me: async () => user }, asServiceRole: { entities } }),
    Deno: { serve: (callback) => { handler = callback; }, env: { get: () => 'mock-key' } },
    Response, fetch, AbortSignal, setTimeout, clearTimeout,
  });
  const request = (body = { user_id: 'owner' }) => handler(new Request('https://mock.invalid', {
    method: 'POST', body: JSON.stringify(body),
  }));
  const noGenerationOrWrites = () => {
    expect(fetch).not.toHaveBeenCalled();
    for (const value of Object.values(entities)) {
      expect(value.create).not.toHaveBeenCalled();
      expect(value.update).not.toHaveBeenCalled();
    }
  };
  return { request, entities, noGenerationOrWrites, fetch };
}

describe('Daily reading access', () => {
  const allow = { id: 'profile', user_id: 'owner', consent_ai_processing: true, preferred_name: 'Private' };
  it.each([null, { id: 'owner', failed: true }, { id: 'another' }, { id: 'another', role: 'admin' }])('rejects an unverified or different owner %j', async user => {
    const run = harness({ user, consents: [allow] });
    expect((await run.request()).status).toBe(user && !user.failed ? 403 : 401);
    expect(run.entities.AstroProfile.filter).not.toHaveBeenCalled();
    run.noGenerationOrWrites();
  });

  it.each([
    { consents: [] }, { consents: [{ ...allow, consent_ai_processing: 'true' }] },
    { consents: [allow, { ...allow, id: 'second', consent_ai_processing: false }] },
    { consents: [{ ...allow, partial: true }] },
    { consents: [{ ...allow, user_id: 'foreign' }] }, { consentError: new Error('offline') },
  ])('requires fresh explicit consent before estimating a chart or writing a reading: %j', async setup => {
    const run = harness({ profiles: [{ ...astro, moon_sign: null, birth_date: '2000-09-29' }], ...setup });
    expect((await run.request({ user_id: 'owner', force: true })).status).toBe(403);
    run.noGenerationOrWrites();
  });

  it('stops before narrative generation on a mismatched chart receipt', async () => {
    const run = harness({ profiles: [{ ...astro, moon_sign: null, birth_date: '2000-09-29' }], consents: [allow] });
    run.fetch.mockResolvedValueOnce({ ok: true, json: async () => ({
      choices: [{ message: { content: '{"moon_sign":"Aries"}' } }],
    }) });
    run.entities.AstroProfile.update.mockResolvedValue({ ...astro, user_id: 'foreign' });
    expect((await run.request()).status).toBe(503);
    expect(run.fetch).toHaveBeenCalledOnce();
    expect(run.entities.HoroscopeReading.create).not.toHaveBeenCalled();
  });

  it('leaves a reading unsaved after consent is revoked during generation', async () => {
    const run = harness({ consents: [allow] });
    run.entities.UserProfile.filter.mockResolvedValueOnce([allow]).mockResolvedValueOnce([allow]).mockResolvedValue([]);
    expect((await run.request()).status).toBe(403);
    expect(run.fetch).toHaveBeenCalledOnce();
    expect(run.entities.HoroscopeReading.create).not.toHaveBeenCalled();
  });

  it('generates a reading without a personal name or unconsented cycle data', async () => {
    const run = harness({ consents: [{ ...allow, last_period_start_date: new Date().toISOString() }] });
    const response = await run.request();
    expect(response.status).toBe(200);
    expect(run.fetch).toHaveBeenCalledOnce();
    expect(run.fetch.mock.calls[0][1].body).not.toContain('Private');
    expect(await response.json()).toMatchObject({ ok: true, reading: { user_id: 'owner', cycle_phase: '' } });
  });
});

describe('actual Sky producer lookup recovery', () => {
  it.each([
    ['rejected daily reading lookup', { readingError: new Error('read unavailable') }],
    ['malformed daily reading lookup', { readings: {} }],
    ['rejected chart lookup', { profileError: new Error('chart unavailable') }],
    ['malformed chart lookup', { profiles: null }],
  ])('should return retryable 503 before generation or writes after a %s', async (_name, setup) => {
    const run = harness(setup);
    const response = await run.request();
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ retryable: true });
    run.noGenerationOrWrites();
  });

  it('should return the exact cached row when the existing chart is complete', async () => {
    const row = { id: 'existing-edition', user_id: 'owner', reading_date: new Date().toISOString().slice(0, 10), narrative: 'Preserved original text' };
    const run = harness({ readings: [row] });
    const response = await run.request();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, cached: true, reading: row });
    run.noGenerationOrWrites();
  });

  it('should retain onboarding 422 when chart absence is confirmed', async () => {
    const run = harness({ profiles: [] });
    const response = await run.request();
    expect(response.status).toBe(422);
    expect(run.entities.HoroscopeReading.filter).not.toHaveBeenCalled();
    run.noGenerationOrWrites();
  });
});
