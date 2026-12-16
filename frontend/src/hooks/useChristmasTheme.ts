import { useSyncExternalStore } from 'react';
import { isChristmasThemeActive } from '../utils/christmasThemeScheduler';
import { watchHospitalDate } from '../utils/hospitalCalendar';

// Passed without arguments so React never re-renders unless the on/off value actually flips.
const getSnapshot = () => isChristmasThemeActive();

/** True from December 1 to 28 (IST). Switches by itself on dashboards left open overnight. */
export const useChristmasTheme = (): boolean => useSyncExternalStore(watchHospitalDate, getSnapshot);
