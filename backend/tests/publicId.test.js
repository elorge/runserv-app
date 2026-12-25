const { generatePublicId, ensurePublicId } = require('../src/utils/publicId');
test('format and uniqueness', () => {
  const seen = new Set();
  for (let i = 0; i < 5000; i += 1) { const id = generatePublicId(); expect(id).toMatch(/^RS-[0-9A-HJKMNP-TV-Z]{8}$/); seen.add(id); }
  expect(seen.size).toBe(5000);
});
const fake = (rows, clash = 0) => ({ user: {
  findUnique: async ({ where }) => rows[where.id] ? { publicId: rows[where.id].publicId } : null,
  updateMany: async ({ where, data }) => {
    if (clash-- > 0) { const e = new Error('x'); e.code = 'P2002'; throw e; }
    const r = rows[where.id]; if (r && r.publicId == null) { r.publicId = data.publicId; return { count: 1 }; } return { count: 0 };
  } } });
test('assigns once and keeps it', async () => {
  const rows = { u1: { publicId: null } };
  const a = await ensurePublicId(fake(rows), 'u1'); const b = await ensurePublicId(fake(rows), 'u1');
  expect(a).toMatch(/^RS-/); expect(b).toBe(a);
});
test('retries on a clash and tolerates a missing column', async () => {
  const rows = { u1: { publicId: null } };
  expect(await ensurePublicId(fake(rows, 2), 'u1')).toMatch(/^RS-/);
  expect(await ensurePublicId({ user: { findUnique: async () => { throw new Error('no column'); } } }, 'u1')).toBeNull();
});
