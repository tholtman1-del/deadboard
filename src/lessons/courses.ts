// The courses: ordered learning paths beside the main path, each a card on Today and a filter in
// the Library. A lesson counts as passed by the course's own rule (soldering: the board works and
// passes inspection; hardware hacking: the answer is found), kept under the course's storage key.
import { tk } from '../i18n';
import { SOLDERING_TRACK_IDS } from '../scenarios/soldering';
import { HACKING_TRACK_IDS } from '../scenarios/hacking';

export type CourseId = 'soldering' | 'hacking';

export interface Course {
  id: CourseId;
  title: string;
  /** One line under the title (desktop) and its short form (phones). */
  sub: string;
  subPhone: string;
  ids: readonly string[];
  /** localStorage key of the passed lesson ids. */
  storage: string;
  /** What the course calls its next step on a lesson card. */
  start: string;
}

export const COURSES: readonly Course[] = [
  {
    id: 'soldering', title: tk('High-reliability soldering'),
    sub: tk('Soldering, rework and inspection, after the US Navy\'s public-domain 2M training (NEETS Module 14)'),
    subPhone: tk('After the US Navy\'s public-domain 2M training'),
    ids: SOLDERING_TRACK_IDS, storage: 'pcbfix_track_accepted', start: tk('Start the repair'),
  },
  {
    id: 'hacking', title: tk('Hardware hacking'),
    sub: tk('Find and use a device\'s debug ports, after the OWASP IoT Security Testing Guide (ISTG)'),
    subPhone: tk('After the OWASP IoT Security Testing Guide'),
    ids: HACKING_TRACK_IDS, storage: 'pcbfix_hack_passed', start: tk('Start'),
  },
];

export function courseOf(scenarioId: string): Course | undefined {
  return COURSES.find((c) => c.ids.includes(scenarioId));
}

/** 1-based lesson number of a board in its course, 0 off every course. */
export function lessonNumber(scenarioId: string): number {
  const c = courseOf(scenarioId);
  return c ? c.ids.indexOf(scenarioId) + 1 : 0;
}
