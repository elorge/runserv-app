const { weekSpend, monthFlow, groupByDay, txMeta, passCode, isInflow, isSettled, summaryRange, weekFromSummary } = require('../walletInsights');

// Wednesday 11 Dec 2026, 15:30 local.
const NOW = new Date(2026, 11, 11, 15, 30);
const at = (y, m, d, h = 12) => new Date(y, m - 1, d, h).toISOString();
const tx = (over) => ({ id: Math.random().toString(36), type: 'DEBIT', status: 'COMPLETED', amount: 1000, description: 'Ride payment', createdAt: at(2026, 12, 11), ...over });

describe('weekSpend', () => {
  test('seven days, oldest first, today last', () => {
    const w = weekSpend([], NOW);
    expect(w.days).toHaveLength(7);
    expect(w.days[6].isToday).toBe(true);
    expect(w.days[0].date.getDate()).toBe(5);
    expect(w.total).toBe(0);
    expect(w.peak).toBe(0);
    expect(w.avg).toBe(0);
  });

  test('sums completed outflows per day; ignores inflows, pending, failed and anything older than 7 days', () => {
    const w = weekSpend([
      tx({ amount: 2450 }),                                         // today
      tx({ amount: 1850, createdAt: at(2026, 12, 10) }),            // yesterday
      tx({ amount: 500, type: 'WITHDRAWAL', createdAt: at(2026, 12, 10) }),
      tx({ amount: 5000, type: 'CREDIT' }),                         // money in - not spend
      tx({ amount: 700, status: 'PENDING' }),                       // not settled
      tx({ amount: 900, status: 'FAILED' }),
      tx({ amount: 9999, createdAt: at(2026, 12, 4) }),             // 7 days ago -> outside window
    ], NOW);
    expect(w.days[6].spent).toBe(2450);
    expect(w.days[5].spent).toBe(2350);
    expect(w.total).toBe(4800);
    expect(w.peak).toBe(2450);
    expect(w.avg).toBe(2400);
  });

  test('bad dates and amounts never break it', () => {
    const w = weekSpend([tx({ createdAt: 'nope' }), tx({ amount: 'abc' }), null && tx()].filter(Boolean), NOW);
    expect(w.total).toBe(0);
  });
});

describe('monthFlow', () => {
  test('counts only this month, only settled, split in / out', () => {
    const f = monthFlow([
      tx({ type: 'CREDIT', amount: 5000 }),
      tx({ type: 'REFUND', amount: 300 }),
      tx({ amount: 2450 }),
      tx({ amount: 1850, type: 'WITHDRAWAL' }),
      tx({ amount: 100, status: 'REJECTED' }),
      tx({ amount: 7777, createdAt: at(2026, 11, 28) }),            // last month
    ], NOW);
    expect(f).toEqual({ in: 5300, out: 4300, net: 1000 });
  });
});

describe('groupByDay', () => {
  test('Today / Yesterday / dated, newest first, items newest first inside a day', () => {
    const a = tx({ id: 'a', createdAt: at(2026, 12, 11, 9) });
    const b = tx({ id: 'b', createdAt: at(2026, 12, 11, 14) });
    const c = tx({ id: 'c', createdAt: at(2026, 12, 10, 20) });
    const d = tx({ id: 'd', createdAt: at(2026, 11, 28, 10) });
    const s = groupByDay([d, a, c, b], NOW);
    expect(s.map((x) => x.kind)).toEqual(['today', 'yesterday', 'date']);
    expect(s[0].items.map((x) => x.id)).toEqual(['b', 'a']);
    expect(s[2].date.getMonth()).toBe(10);
  });
  test('empty and invalid dates are safe', () => {
    expect(groupByDay([], NOW)).toEqual([]);
    expect(groupByDay([tx({ createdAt: 'x' })], NOW)).toEqual([]);
  });
});

describe('txMeta', () => {
  test.each([
    [{ type: 'DEBIT', description: 'Ride payment' }, 'car-outline', 'out'],
    [{ type: 'DEBIT', description: 'Delivery payment' }, 'cube-outline', 'out'],
    [{ type: 'CREDIT', description: 'Wallet top-up' }, 'arrow-down-outline', 'in'],
    [{ type: 'WITHDRAWAL', description: 'Withdrawal to bank' }, 'arrow-redo-outline', 'out'],
    [{ type: 'REFUND', description: 'Ride refund' }, 'refresh-outline', 'in'],
    [{ type: 'DEBIT', description: 'MTN airtime recharge' }, 'call-outline', 'out'],
    [{ type: 'DEBIT', description: 'Electricity token' }, 'flash-outline', 'out'],
    [{ type: 'CREDIT', description: 'Transfer received from Ada' }, 'swap-horizontal-outline', 'in'],
    [{ type: 'DEBIT', description: '' }, 'arrow-up-outline', 'out'],
  ])('%j', (input, icon, tone) => {
    expect(txMeta(input)).toEqual({ icon, tone });
  });
});

describe('small helpers', () => {
  test('passCode is stable and well-formed', () => {
    expect(passCode('9f2c-41ab-77de')).toBe('RS-77DE');
    expect(passCode('9f2c-41ab-77de')).toBe(passCode('9f2c-41ab-77de'));
    expect(passCode(undefined)).toBe('RS-0000');
    expect(passCode('ab')).toBe('RS-00AB');
  });
  test('inflow / settled predicates', () => {
    expect(isInflow({ type: 'credit' })).toBe(true);
    expect(isInflow({ type: 'DEBIT' })).toBe(false);
    expect(isSettled({ status: 'completed' })).toBe(true);
    expect(isSettled({ status: 'PENDING' })).toBe(false);
  });
});

describe('server summary helpers', () => {
  test('summaryRange is the start of the local month and of the 7-day window', () => {
    const r = summaryRange(NOW);
    const m = new Date(r.monthStart); const w = new Date(r.weekStart);
    expect([m.getFullYear(), m.getMonth(), m.getDate(), m.getHours()]).toEqual([2026, 11, 1, 0]);
    expect([w.getFullYear(), w.getMonth(), w.getDate(), w.getHours()]).toEqual([2026, 11, 5, 0]);   // 6 days before the 11th
  });

  test('weekFromSummary buckets the server rows exactly like the local calculation', () => {
    const rows = [{ amount: 2450, createdAt: at(2026, 12, 11) }, { amount: 1850, createdAt: at(2026, 12, 10) }, { amount: 500, createdAt: at(2026, 12, 10) }];
    const w = weekFromSummary(rows, NOW);
    expect(w.days[6].spent).toBe(2450);
    expect(w.days[5].spent).toBe(2350);
    expect(w.total).toBe(4800);
    expect(weekFromSummary(undefined, NOW).total).toBe(0);
  });
});
