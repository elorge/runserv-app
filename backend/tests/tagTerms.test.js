'use strict';
const terms = require('../src/services/tagAlong/tagTerms.service');
const content = require('../src/content/tagTerms');

const fakeAcc = (rows = []) => ({
  findFirst: async ({ where }) => rows.find((r) => r.userId === where.userId && r.role === where.role && r.version === where.version) || null,
  upsert: async ({ create }) => { if (!rows.some((r) => r.userId === create.userId && r.role === create.role && r.version === create.version)) rows.push(create); return create; },
});

describe('terms text', () => {
  test('both roles have text, checkboxes, a 112-first notice and an insurance section', () => {
    for (const role of ['RIDER', 'HOST']) {
      const v = terms.view(role);
      expect(v.version).toBe(content.VERSION); expect(v.checks.length).toBeGreaterThan(1);
      const all = JSON.stringify(v.sections);
      expect(all).toMatch(/112/); expect(all).toMatch(/Insurance/); expect(all).toMatch(/location/i);
    }
    expect(terms.view('NOPE')).toBeNull();
  });
});

describe('accepting', () => {
  test('accept records the current version once; old version is refused', async () => {
    const rows = []; const p = { tagTermsAcceptance: fakeAcc(rows) };
    expect(await terms.status(p, 'u1', 'RIDER')).toMatchObject({ accepted: false });
    await expect(terms.accept(p, 'u1', 'RIDER', { version: 'old' })).rejects.toMatchObject({ code: 'TAG_TERMS_OUTDATED' });
    await terms.accept(p, 'u1', 'RIDER', { version: content.VERSION, ip: '1.1.1.1' });
    await terms.accept(p, 'u1', 'RIDER', { version: content.VERSION });
    expect(rows).toHaveLength(1);
    expect((await terms.status(p, 'u1', 'RIDER')).accepted).toBe(true);
    expect((await terms.status(p, 'u1', 'HOST')).accepted).toBe(false);   // rider consent is not host consent
  });
  test('requireAccepted blocks, passes after accepting, and can be switched off', async () => {
    const rows = []; const p = { tagTermsAcceptance: fakeAcc(rows) };
    await expect(terms.requireAccepted(p, 'u1', 'HOST', {})).rejects.toMatchObject({ code: 'TAG_TERMS_REQUIRED', status: 403, details: { role: 'HOST', version: content.VERSION } });
    await expect(terms.requireAccepted(p, 'u1', 'HOST', { tag_terms_required: false })).resolves.toBeUndefined();
    await terms.accept(p, 'u1', 'HOST', { version: content.VERSION });
    await expect(terms.requireAccepted(p, 'u1', 'HOST', {})).resolves.toBeUndefined();
  });
  test('a new text version asks again', async () => {
    const rows = [{ userId: 'u1', role: 'RIDER', version: 'older' }]; const p = { tagTermsAcceptance: fakeAcc(rows) };
    await expect(terms.requireAccepted(p, 'u1', 'RIDER', {})).rejects.toMatchObject({ code: 'TAG_TERMS_REQUIRED' });
  });
});
