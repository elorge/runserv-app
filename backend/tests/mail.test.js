process.env.BREVO_API_KEY = 'test'; process.env.EMAIL_FROM = 'Runserv <no-reply@runserv.org>';
const saved = [];
jest.mock('../src/lib/prisma', () => ({ user: { findFirst: async () => ({ id: 'u' }) }, mailItem: { create: async ({ data }) => saved.push(data) } }));
global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ messageId: 'm' }) }));
const email = require('../src/services/email.service');
const mail = require('../src/services/mail.service');
const wait = () => new Promise((r) => setTimeout(r, 30));
beforeEach(() => { saved.length = 0; });

test('everyday emails are copied to the inbox', async () => {
  await email.sendBonusEmail('a@b.com', 'Ada', { amount: 500 });
  await email.sendAccountReactivatedEmail('a@b.com', 'Ada');
  await wait(); expect(saved.map((s) => s.subject)).toHaveLength(2);
});
test('codes, reset links and passwords are not', async () => {
  await email.sendOtp('a@b.com', '123456');
  await email.sendPasswordResetEmail('a@b.com', 'Ada', 'tok');
  await email.sendVerificationEmail('a@b.com', 'Ada', 'tok');
  await email.sendDriverApprovedEmail('a@b.com', 'Ada', { source: 'admin_created', password: 'Secret123' });
  await wait(); expect(saved).toEqual([]);
});
test('asks for confirmation before sending', async () => {
  const create = jest.fn();
  const db = { user: { findMany: async () => [{ id: '1' }, { id: '2' }] }, mailCampaign: { create }, mailItem: {} };
  await expect(mail.send(db, 's', { audience: 'ALL', subject: 'Hi', body: 'Hello' })).resolves.toEqual({ needsConfirm: true, recipients: 2 });
  expect(create).not.toHaveBeenCalled();
});

test('the queue stops at the daily limit', async () => {
  delete process.env.RESEND_API_KEY; process.env.MAIL_BREVO_DAILY = '200';
  const findMany = jest.fn(async () => []);
  const count = jest.fn(async () => 199);
  const db = { mailOptOut: { findMany: async () => [] }, mailItem: { count, findMany } };
  await mail.processQueue(db);
  expect(findMany.mock.calls[0][0].take).toBe(1);
  count.mockResolvedValue(200); findMany.mockClear();
  await mail.processQueue(db);
  expect(findMany).not.toHaveBeenCalled();
});
test('marketing email is queued only for people who ticked the box', async () => {
  let rows;
  const db = { user: { findMany: async () => [{ id: '1' }, { id: '2' }] }, mailCampaign: { create: async () => ({ id: 'c' }) }, mailConsent: { findMany: async () => [{ userId: '2' }] }, mailItem: { createMany: async ({ data }) => { rows = data; } } };
  await mail.send(db, 's', { audience: 'ALL', subject: 'Hi', body: 'Hello', email: true, confirmCount: 2 });
  expect(rows.map((r) => r.emailStatus)).toEqual([null, 'PENDING']);
});
