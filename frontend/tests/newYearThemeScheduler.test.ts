import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isChristmasThemeActive } from '../src/utils/christmasThemeScheduler.ts';
import { watchHospitalDate } from '../src/utils/hospitalCalendar.ts';
import {
  getCelebrationYear,
  getNewYearThemeStatus,
  getNextNewYearActivationDate,
  isNewYearThemeActive,
} from '../src/utils/newYearThemeScheduler.ts';

const ist = (value: string) => new Date(`${value}+05:30`);

test('follows the schedule table', () => {
  const cases: [string, boolean][] = [
    ['2026-12-29', false],
    ['2026-12-30', true],
    ['2026-12-31', true],
    ['2027-01-01', true],
    ['2027-01-15', true],
    ['2027-01-30', true],
    ['2027-01-31', false],
    ['2027-02-01', false],
    ['2027-06-15', false],
    ['2027-12-29', false],
    ['2027-12-30', true],
    ['2028-01-30', true],
    ['2028-01-31', false],
  ];
  for (const [date, expected] of cases) assert.equal(isNewYearThemeActive(ist(`${date}T12:00:00`)), expected, date);
});

test('switches exactly at midnight IST, every year', () => {
  for (let y = 2025; y <= 2100; y++) {
    assert.equal(isNewYearThemeActive(ist(`${y}-12-29T23:59:59.999`)), false);
    assert.equal(isNewYearThemeActive(ist(`${y}-12-30T00:00:00.000`)), true);
    assert.equal(isNewYearThemeActive(ist(`${y}-12-31T23:59:59.999`)), true);
    assert.equal(isNewYearThemeActive(ist(`${y + 1}-01-01T00:00:00.000`)), true);
    assert.equal(isNewYearThemeActive(ist(`${y + 1}-01-30T23:59:59.999`)), true);
    assert.equal(isNewYearThemeActive(ist(`${y + 1}-01-31T00:00:00.000`)), false);
  }
});

test('uses the IST date even when the UTC date differs', () => {
  assert.equal(isNewYearThemeActive(new Date('2026-12-29T18:29:59Z')), false);
  assert.equal(isNewYearThemeActive(new Date('2026-12-29T18:30:00Z')), true);
  assert.equal(isNewYearThemeActive(new Date('2027-01-30T18:29:59Z')), true);
  assert.equal(isNewYearThemeActive(new Date('2027-01-30T18:30:00Z')), false);
});

test('celebrates the same year on both sides of January 1', () => {
  for (const date of ['2026-12-30T00:00:00', '2026-12-31T23:59:59', '2027-01-01T00:00:00', '2027-01-30T23:59:59']) {
    assert.equal(getCelebrationYear(ist(date)), 2027, date);
  }
  assert.equal(getCelebrationYear(ist('2027-12-30T00:00:00')), 2028);
  assert.equal(getCelebrationYear(ist('2028-01-30T23:59:59')), 2028);
});

test('reports the next activation and deactivation', () => {
  assert.deepEqual(getNextNewYearActivationDate(ist('2026-12-29T23:59:59')), ist('2026-12-30T00:00:00'));
  assert.deepEqual(getNextNewYearActivationDate(ist('2026-12-30T00:00:00')), ist('2027-12-30T00:00:00'));
  assert.deepEqual(getNextNewYearActivationDate(ist('2027-01-10T00:00:00')), ist('2027-12-30T00:00:00'));
  assert.deepEqual(getNextNewYearActivationDate(ist('2027-01-31T00:00:00')), ist('2027-12-30T00:00:00'));
  const status = getNewYearThemeStatus(ist('2026-12-31T12:00:00'));
  assert.equal(status.isActive, true);
  assert.equal(status.celebrationYear, 2027);
  assert.deepEqual(status.nextDeactivation, ist('2027-01-31T00:00:00'));
});

test('never overlaps the Christmas theme', () => {
  for (let hour = 0; hour < 24 * 366; hour++) {
    const now = new Date(ist('2027-12-01T00:00:00').getTime() + hour * 3_600_000);
    assert.equal(isChristmasThemeActive(now) && isNewYearThemeActive(now), false, now.toISOString());
  }
});

test('a dashboard left open goes off, on and off again by itself', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: ist('2026-12-29T23:59:30') });
  (globalThis as Record<string, unknown>).document = { addEventListener() {}, removeEventListener() {} };
  let active = isNewYearThemeActive();
  const stop = watchHospitalDate(() => {
    active = isNewYearThemeActive();
  });
  assert.equal(active, false);
  t.mock.timers.tick(30_000);
  assert.equal(active, true);
  t.mock.timers.setTime(ist('2027-01-30T23:59:00').getTime());
  t.mock.timers.tick(60_000);
  assert.equal(active, false);
  stop();
  delete (globalThis as Record<string, unknown>).document;
});
