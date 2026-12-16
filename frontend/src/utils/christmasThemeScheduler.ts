import { getHospitalDate, HOSPITAL_TIME_ZONE, hospitalMidnight } from './hospitalCalendar.ts';

/**
 * Annual schedule for the Christmas theme: active December 1-28 (inclusive) every year.
 *
 * Dates are always read in the hospital timezone, so a TV whose own clock is set to another
 * timezone still switches at midnight IST. Nothing is stored and no API is called: the state is
 * derived from the current time whenever it is needed.
 */
const CHRISTMAS_MONTH = 12;
const FIRST_DAY = 1;
const LAST_DAY = 28;

export interface ChristmasThemeStatus {
  isActive: boolean;
  timeZone: string;
  /** Start of the next December 1 (IST). During the season this is next year's. */
  nextActivation: Date;
  /** The instant the current or upcoming season ends: December 29, 00:00 IST. */
  nextDeactivation: Date;
}

export const isChristmasThemeActive = (now: Date = new Date()): boolean => {
  const { month, day } = getHospitalDate(now);
  return month === CHRISTMAS_MONTH && day >= FIRST_DAY && day <= LAST_DAY;
};

export const getNextChristmasActivationDate = (now: Date = new Date()): Date => {
  const { year } = getHospitalDate(now);
  const thisYear = hospitalMidnight(year, CHRISTMAS_MONTH, FIRST_DAY);
  return thisYear > now ? thisYear : hospitalMidnight(year + 1, CHRISTMAS_MONTH, FIRST_DAY);
};

export const getChristmasThemeStatus = (now: Date = new Date()): ChristmasThemeStatus => {
  const { year } = getHospitalDate(now);
  const thisYearEnd = hospitalMidnight(year, CHRISTMAS_MONTH, LAST_DAY + 1);
  return {
    isActive: isChristmasThemeActive(now),
    timeZone: HOSPITAL_TIME_ZONE,
    nextActivation: getNextChristmasActivationDate(now),
    nextDeactivation: thisYearEnd > now ? thisYearEnd : hospitalMidnight(year + 1, CHRISTMAS_MONTH, LAST_DAY + 1),
  };
};
