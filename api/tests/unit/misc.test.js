const { startOfPeriod } = require('../../src/utils/dates');
const { maskPhone } = require('../../src/utils/logger');
const { looksLikeAudio } = require('../../src/middleware/upload');
const { norm } = require('../../src/services/resolve');
const cache = require('../../src/services/cache');

test('logs mask phone numbers', () => {
  expect(maskPhone('call +923001234567 now')).not.toContain('1234567');
  expect(maskPhone('0300-1234567')).toMatch(/\*\*\*67$/);
});

test('audio magic bytes: real audio passes, text/exe renamed to audio fails', () => {
  expect(looksLikeAudio(Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0, 0, 0, 0, 0, 0, 0, 0]))).toBe(true);
  expect(looksLikeAudio(Buffer.from('RIFF\0\0\0\0WAVEfmt '))).toBe(true);
  expect(looksLikeAudio(Buffer.from('MZ this is a program....'))).toBe(false);
  expect(looksLikeAudio(Buffer.from('<script>alert(1)</script>'))).toBe(false);
});

test('customer name normalisation drops honorifics', () => {
  expect(norm('Mr. Ahmed Sahib')).toBe('ahmed');
});

test('business day starts at midnight Pakistan time', () => {
  const d = startOfPeriod('today', new Date('2026-12-16T02:10:00+05:00'));
  expect(d.toISOString()).toBe('2026-12-15T19:00:00.000Z');
});

test('cache keys always carry the tenant, and refuse without one', () => {
  expect(cache.key('LHR1', 'dashboard')).toBe('LHR1:dashboard');
  expect(() => cache.key(undefined, 'dashboard')).toThrow();
});
