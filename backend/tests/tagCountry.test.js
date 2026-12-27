jest.mock('../src/lib/prisma', () => ({}));
const country = require('../src/services/tagAlong/tagCountry.service');
const flags = require('../src/services/tagAlong/tagFlags');
const terms = require('../src/content/tagTerms');
const payout = require('../src/services/tagAlong/tagPayout.service');

const mkSettings = ({ source = 'global', vals = {}, reviewed = false, currency = 'GHS' } = {}) => ({
  describeCountrySettings: async () => ({ currency, pricingReviewed: reviewed, settings: ['utc_offset_minutes', 'tag_emergency_number', 'tag_sos_phone', 'tag_enabled'].map((k) => ({ key: k, source, value: vals[k] })) }),
  getEffectiveSettings: async () => ({ values: { tag_enabled: true }, currency }),
});

describe('country readiness', () => {
  test('a new country with nothing set is blocked: no terms, no time zone, no SOS line', async () => {
    const r = await country.readiness('GH', { settings: mkSettings(), env: {} });
    const st = Object.fromEntries(r.checks.map((c) => [c.key, c.status]));
    expect(st).toMatchObject({ terms: 'missing', utc: 'missing', sos: 'missing', prices: 'warn', routing: 'warn' });
    expect(r.ready).toBe(false);
    expect(r.blocking).toBeGreaterThanOrEqual(3);
    expect(r.manual.length).toBeGreaterThan(0);
  });
  test('Nigeria has terms (not yet lawyer-approved so a warning)', async () => {
    const r = await country.readiness('NG', { settings: mkSettings({ currency: 'NGN', vals: { tag_sos_phone: '0800' } }), env: { OSRM_URL: 'x', TAG_ALONG_ENABLED: 'true' } });
    expect(r.checks.find((c) => c.key === 'terms').status).toBe('warn');
    expect(r.checks.find((c) => c.key === 'sos').status).toBe('ok');
  });
});

describe('terms by country', () => {
  test('only Nigeria has text today; another country has none', () => {
    expect(terms.hasTerms('NG')).toBe(true);
    expect(terms.hasTerms('GH')).toBe(false);
    expect(terms.get('RIDER', 'GH')).toBeNull();
    expect(terms.get('RIDER')).toBeTruthy();
  });
  test('Tag along cannot be live in a country without terms, even if every switch is on', async () => {
    process.env.TAG_ALONG_ENABLED = 'true';
    const s = { getEffectiveSettings: async () => ({ values: { tag_enabled: true }, currency: 'GHS' }) };
    expect(await flags.isEnabled('NG', { settings: s })).toBe(true);
    expect(await flags.isEnabled('GH', { settings: s })).toBe(false);
    delete process.env.TAG_ALONG_ENABLED;
  });
});

describe('fleet drivers are paid through their fleet', () => {
  test('active fleet: the fleet owner receives; independent driver receives directly', async () => {
    const db = { fleetDriverAssignment: { findFirst: async ({ where }) => (where.driverUserId === 'd1' ? { fleetPartner: { ownerUserId: 'owner1' } } : null) } };
    expect(await payout.payoutUserFor(db, 'd1')).toBe('owner1');
    expect(await payout.payoutUserFor(db, 'd2')).toBe('d2');
    expect(await payout.payoutUserFor({}, 'd3')).toBe('d3');
  });
});
