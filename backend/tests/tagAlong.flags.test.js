jest.mock('../src/lib/prisma', () => ({}));
const flags = require('../src/services/tagAlong/tagFlags');
const cs = require('../src/services/countrySettings.service');

const fake = (v) => ({ getEffectiveSettings: async () => ({ values: v, currency: 'NGN' }) });
afterEach(() => { delete process.env.TAG_ALONG_ENABLED; });

test('off unless BOTH the env switch and the country setting are on', async () => {
  expect(await flags.isEnabled('NG', { settings: fake({ tag_enabled: true }) })).toBe(false);
  process.env.TAG_ALONG_ENABLED = 'true';
  expect(await flags.isEnabled('NG', { settings: fake({ tag_enabled: false }) })).toBe(false);
  expect(await flags.isEnabled('NG', { settings: fake({ tag_enabled: true }) })).toBe(true);
});
test('a settings failure means off, never an error', async () => {
  process.env.TAG_ALONG_ENABLED = 'true';
  expect(await flags.isEnabled('NG', { settings: { getEffectiveSettings: async () => { throw new Error('db'); } } })).toBe(false);
});
test('gate answers 404 TAG_DISABLED when off', async () => {
  let err; await flags.requireEnabled({ user: { countryCode: 'NG' } }, {}, (e) => { err = e; });
  expect(err.statusCode || err.status).toBe(404); expect(err.code).toBe('TAG_DISABLED');
});
test('all Tag Along settings exist, are in their own group, and Tag Along starts switched off', () => {
  const tag = cs.DEFS.filter((d) => d.group === 'tagalong');
  expect(tag.length).toBeGreaterThanOrEqual(20);
  expect(cs.GROUPS.some((g) => g.id === 'tagalong')).toBe(true);
  expect(cs.DEF_BY_KEY.tag_enabled.base).toBe(false);
  for (const k of ['tag_service_fee_percent', 'tag_max_price_per_km', 'tag_min_price_per_km', 'tag_free_cancel_minutes', 'tag_alert_first_minutes', 'tag_alert_second_minutes']) expect(cs.DEF_BY_KEY[k]).toBeTruthy();
  expect(cs.DEF_BY_KEY.tag_max_price_per_km.base).toBeGreaterThan(cs.DEF_BY_KEY.tag_min_price_per_km.base);
});
test('the migration creates every table the schema declares', () => {
  const fs = require('fs'); const path = require('path');
  const dir = path.join(__dirname, '../prisma/migrations');
  const sql = fs.readdirSync(dir).filter((d) => /tag/i.test(d)).sort().map((d) => fs.readFileSync(path.join(dir, d, 'migration.sql'), 'utf8')).join('\n');   // every Tag Along migration, slice by slice
  const schema = fs.readFileSync(path.join(__dirname, '../prisma/schema.prisma'), 'utf8');
  for (const m of schema.match(/^model Tag\w+/gm)) expect(sql).toContain(`CREATE TABLE IF NOT EXISTS "${m.replace('model ', '')}"`);
  expect(sql).toContain('"seatsTaken" <= "seats"');
});
