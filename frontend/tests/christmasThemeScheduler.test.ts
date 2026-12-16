import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  getChristmasThemeStatus,
  getNextChristmasActivationDate,
  isChristmasThemeActive,
} from '../src/utils/christmasThemeScheduler.ts';
import { getNextCheckDelay, watchHospitalDate } from '../src/utils/hospitalCalendar.ts';

const ist = (value: string) => new Date(`${value}+05:30`);
const years = [2026, 2027, 2028, 2029, 2030, 2050, 2099];

test('is on from December 1 to 28 and off otherwise, every year', () => {
  for (const y of years) {
    const cases: [string, boolean][] = [
      [`${y}-01-01T12:00:00`, false],
      [`${y}-02-28T12:00:00`, false],
      [`${y}-11-01T12:00:00`, false],
      [`${y}-11-30T12:00:00`, false],
      [`${y}-12-01T12:00:00`, true],
      [`${y}-12-10T12:00:00`, true],
      [`${y}-12-15T12:00:00`, true],
      [`${y}-12-20T12:00:00`, true],
      [`${y}-12-28T12:00:00`, true],
      [`${y}-12-29T12:00:00`, false],
      [`${y}-12-31T23:59:59`, false],
    ];
    for (const [date, expected] of cases) assert.equal(isChristmasThemeActive(ist(date)), expected, date);
  }
});

test('switches exactly at midnight IST', () => {
  for (const y of years) {
    assert.equal(isChristmasThemeActive(ist(`${y}-11-30T23:59:59.999`)), false);
    assert.equal(isChristmasThemeActive(ist(`${y}-12-01T00:00:00.000`)), true);
    assert.equal(isChristmasThemeActive(ist(`${y}-12-28T23:59:59.999`)), true);
    assert.equal(isChristmasThemeActive(ist(`${y}-12-29T00:00:00.000`)), false);
  }
});

test('uses the IST date even when the UTC date differs', () => {
  assert.equal(isChristmasThemeActive(new Date('2026-11-30T18:29:59Z')), false);
  assert.equal(isChristmasThemeActive(new Date('2026-11-30T18:30:00Z')), true);
  assert.equal(isChristmasThemeActive(new Date('2026-12-28T18:29:59Z')), true);
  assert.equal(isChristmasThemeActive(new Date('2026-12-28T18:30:00Z')), false);
});

test('next activation is this year before the season and next year from December 1', () => {
  assert.deepEqual(getNextChristmasActivationDate(ist('2026-11-30T23:59:59')), ist('2026-12-01T00:00:00'));
  assert.deepEqual(getNextChristmasActivationDate(ist('2026-12-01T00:00:00')), ist('2027-12-01T00:00:00'));
  assert.deepEqual(getNextChristmasActivationDate(ist('2026-12-29T00:00:00')), ist('2027-12-01T00:00:00'));
  assert.deepEqual(getNextChristmasActivationDate(ist('2028-01-01T00:00:00')), ist('2028-12-01T00:00:00'));
});

test('status reports the end of the current or upcoming season', () => {
  const during = getChristmasThemeStatus(ist('2026-12-15T12:00:00'));
  assert.equal(during.isActive, true);
  assert.deepEqual(during.nextDeactivation, ist('2026-12-29T00:00:00'));
  const after = getChristmasThemeStatus(ist('2026-12-29T00:00:00'));
  assert.equal(after.isActive, false);
  assert.deepEqual(after.nextDeactivation, ist('2027-12-29T00:00:00'));
});

test('checks at midnight, and at least once a minute', () => {
  assert.equal(getNextCheckDelay(ist('2026-11-30T12:00:00')), 60_000);
  assert.equal(getNextCheckDelay(ist('2026-11-30T23:59:50')), 10_000);
  assert.equal(getNextCheckDelay(ist('2026-12-31T23:59:59')), 1_000);
});

test('a dashboard left open crosses both boundaries, then cleans up', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: ist('2026-11-30T23:59:30') });
  const listeners = new Set<unknown>();
  (globalThis as Record<string, unknown>).document = {
    addEventListener: (_: string, fn: unknown) => listeners.add(fn),
    removeEventListener: (_: string, fn: unknown) => listeners.delete(fn),
  };
  let checks = 0;
  let active = isChristmasThemeActive();
  const stop = watchHospitalDate(() => {
    checks += 1;
    active = isChristmasThemeActive();
  });

  t.mock.timers.tick(29_999);
  assert.equal(active, false);
  t.mock.timers.tick(1);
  assert.equal(active, true);

  t.mock.timers.setTime(ist('2026-12-28T23:59:00').getTime());
  t.mock.timers.tick(60_000);
  assert.equal(active, false);

  stop();
  const before = checks;
  t.mock.timers.tick(600_000);
  assert.equal(checks, before);
  assert.equal(listeners.size, 0);
  delete (globalThis as Record<string, unknown>).document;
});
