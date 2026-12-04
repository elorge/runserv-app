import {
  cleanAds, rotationMs, nextIndex, clampIndex, shouldAutoAdvance, createImpressionLedger, isGoneError, MAX_ADS, DEFAULT_ROTATION_SECONDS,
} from '../adverts';

const ad = (o = {}) => ({ id: 'a1', title: 'Fresh bread', subtitle: null, advertiserName: 'Bakery Co', imageUrl: 'https://img.example.com/a.jpg', ctaLabel: null, ...o });

describe('rotation time', () => {
  test('follows the server, clamped to a readable 3–30 seconds', () => {
    expect(rotationMs(5)).toBe(5000);
    expect(rotationMs(1)).toBe(3000);
    expect(rotationMs(999)).toBe(30000);
    expect(rotationMs('8')).toBe(8000);
  });
  test('falls back to the default when the server value is missing or odd', () => {
    for (const v of [undefined, null, 'abc', 0, -4, NaN]) expect(rotationMs(v)).toBe(DEFAULT_ROTATION_SECONDS * 1000);
  });
});

describe('cleanAds — nothing broken ever reaches the screen', () => {
  test('keeps good ads in the server’s order and trims text', () => {
    const out = cleanAds([ad({ id: 'a', title: '  Hello  ' }), ad({ id: 'b', subtitle: ' Two ', ctaLabel: ' Shop ' })]);
    expect(out.map((a) => a.id)).toEqual(['a', 'b']);
    expect(out[0].title).toBe('Hello');
    expect(out[1]).toMatchObject({ subtitle: 'Two', ctaLabel: 'Shop' });
  });
  test.each([
    ['no id', { id: '' }], ['no title', { title: '  ' }], ['http image', { imageUrl: 'http://img.example.com/a.jpg' }],
    ['no image', { imageUrl: null }], ['script image', { imageUrl: 'javascript:alert(1)' }], ['credentials in image link', { imageUrl: 'https://u:p@img.example.com/a.jpg' }],
  ])('drops an ad with %s', (_n, o) => expect(cleanAds([ad(o)])).toEqual([]));
  test('drops duplicates and non-objects, and never returns more than the carousel limit', () => {
    expect(cleanAds([ad(), ad(), null, 7, 'x']).length).toBe(1);
    expect(cleanAds(Array.from({ length: 20 }, (_, i) => ad({ id: `a${i}` }))).length).toBe(MAX_ADS);
    expect(cleanAds(undefined)).toEqual([]);
    expect(cleanAds({})).toEqual([]);
  });
  test('the advertiser’s link is never part of an ad on the phone', () => {
    expect(Object.keys(cleanAds([ad({ destinationUrl: 'https://secret.example.com' })])[0]).sort())
      .toEqual(['advertiserName', 'ctaLabel', 'id', 'imageUrl', 'subtitle', 'title']);
  });
});

describe('moving between slides', () => {
  test('next wraps to the first', () => { expect(nextIndex(0, 3)).toBe(1); expect(nextIndex(2, 3)).toBe(0); expect(nextIndex(0, 0)).toBe(0); });
  test('an index is always inside the list', () => {
    expect(clampIndex(5, 3)).toBe(2); expect(clampIndex(-1, 3)).toBe(0); expect(clampIndex(1, 3)).toBe(1); expect(clampIndex(4, 0)).toBe(0);
  });
});

describe('automatic swiping', () => {
  const base = { count: 3, dragging: false, screenActive: true, appActive: true, reduceMotion: false };
  test('runs only when there is more than one ad and nothing is in the way', () => {
    expect(shouldAutoAdvance(base)).toBe(true);
    expect(shouldAutoAdvance({ ...base, count: 1 })).toBe(false);
    expect(shouldAutoAdvance({ ...base, count: 0 })).toBe(false);
  });
  test.each([['touching it', { dragging: true }], ['another screen on top', { screenActive: false }], ['app in the background', { appActive: false }], ['reduce motion on', { reduceMotion: true }]])(
    'stops while %s', (_n, o) => expect(shouldAutoAdvance({ ...base, ...o })).toBe(false));
});

describe('impression ledger', () => {
  test('an ad is reported once per hour, however often it comes back on screen', () => {
    const l = createImpressionLedger(3600000);
    expect(l.take(['a', 'b'], 0)).toEqual(['a', 'b']);
    expect(l.take(['a'], 1000)).toEqual([]);
    expect(l.take(['a', 'c', 'c'], 2000)).toEqual(['c']);
    expect(l.take(['a'], 3600000)).toEqual(['a']);
  });
  test('a report that failed to send can be retried', () => {
    const l = createImpressionLedger();
    expect(l.take(['a'], 0)).toEqual(['a']);
    l.forget(['a']);
    expect(l.take(['a'], 1)).toEqual(['a']);
  });
});

describe('errors', () => {
  test('a 404 means the ad is gone, other failures do not', () => {
    expect(isGoneError({ status: 404 })).toBe(true);
    expect(isGoneError({ statusCode: 404 })).toBe(true);
    expect(isGoneError({ response: { status: 404 } })).toBe(true);
    expect(isGoneError({ status: 500 })).toBe(false);
    expect(isGoneError(undefined)).toBe(false);
  });
});
