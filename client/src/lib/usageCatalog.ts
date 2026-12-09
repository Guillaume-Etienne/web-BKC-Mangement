import { PAGES } from '../utils/routes'
import { OPTIONS_GROUPS } from '../components/management/OptionsMenu'

/** Every page and tab that can be counted, so Options → Usage can also list
 *  the ones nobody opens (a screen at 0 never reaches the database).
 *
 *  Pages come from utils/routes.ts and Options tabs from OptionsMenu, so those
 *  cannot drift. The other tabs are listed by hand: add a line here when a page
 *  gets a tab (same id as the `useTrackTab(page, tab)` call). A tab missing here
 *  still shows once it is opened — it just can't be reported as unused. */
export const KNOWN_TABS: Record<string, readonly string[]> = {
  planning:   ['accommodations', 'lessons', 'now', 'forecast', 'outlook'],
  accounting: ['dashboard', 'bookings', 'instructors', 'houses', 'palmeiras', 'agencies', 'associates', 'cashflow', 'expenses', 'events', 'unverified'],
  activities: ['providers', 'safaris'],
  documents:  ['overview', 'visa', 'summary', 'guide', 'welcome', 'templates'],
  equipment:  ['inventory', 'rentals', 'revenue', 'assets'],
  requests:   ['enquiries', 'forms', 'quotes'],
  taxis:      ['planning', 'finance', 'drivers'],
  management: OPTIONS_GROUPS.flatMap(g => g.items.map(i => i.id)),
}

export const KNOWN_PAGES: readonly string[] = PAGES
