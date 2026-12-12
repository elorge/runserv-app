const { parseCatalog, hasRoute, BILL_CATEGORIES, BILL_SCREEN } = require('../billsCatalog');

describe('parseCatalog', () => {
  test('accepts the shapes the API client can hand back and keeps only known categories', () => {
    expect(parseCatalog({ data: { categories: ['AIRTIME', 'data', 'LOTTERY'] } })).toEqual({ enabled: true, categories: ['AIRTIME', 'DATA'] });
    expect(parseCatalog({ data: { data: { categories: [{ id: 'ELECTRICITY' }] } } })).toEqual({ enabled: true, categories: ['ELECTRICITY'] });
  });
  test('anything else means "not live yet"', () => {
    expect(parseCatalog(undefined)).toEqual({ enabled: false, categories: [] });
    expect(parseCatalog({ data: {} })).toEqual({ enabled: false, categories: [] });
    expect(parseCatalog({ data: { categories: [] } })).toEqual({ enabled: false, categories: [] });
  });
  test('every catalog category has an icon and a tint', () => {
    BILL_CATEGORIES.forEach((c) => { expect(c.icon).toBeTruthy(); expect(c.tint).toMatch(/^#[0-9A-F]{6}$/i); });
  });
});

describe('hasRoute', () => {
  const nav = (routeNames, parent) => ({ getState: () => ({ routeNames }), getParent: () => parent });
  test('finds the screen on this navigator or any parent', () => {
    expect(hasRoute(nav(['A'], nav([BILL_SCREEN])))).toBe(true);
    expect(hasRoute(nav([BILL_SCREEN]))).toBe(true);
  });
  test('false when it is not registered anywhere, and never throws', () => {
    expect(hasRoute(nav(['A'], nav(['B'])))).toBe(false);
    expect(hasRoute(undefined)).toBe(false);
    expect(hasRoute({})).toBe(false);
  });
});
