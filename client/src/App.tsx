import './index.css'
import { useState, useEffect, useCallback, useRef, lazy, Suspense } from 'react'
import type { QuoteBookingStart } from './utils/quoteToBooking'
import type { Session } from '@supabase/supabase-js'
import { supabase } from './lib/supabase'
import Navigation from './components/layout/Navigation'
import RecoveryBoundary from './components/layout/RecoveryBoundary'
import LoginPage from './pages/LoginPage'
import HomePage from './pages/HomePage'
import { computePendingActions, splitDismissed } from './components/pending/pendingActions'
import type { PendingAction, Dismissal, Page } from './components/pending/pendingActions'
import type { Booking, Payment, Enquiry } from './types/database'
import type { EnquirySubmission } from './utils/enquiries'
import { isSettled, isQualified, lastSignOfEnquiry, silenceDays, submissionsByEnquiry, SILENCE_WARN_DAYS } from './utils/enquiries'
import { computeFollowUps } from './utils/followUps'
import type { FollowUp } from './utils/followUps'
import { computeMovements } from './utils/movements'
import type { DayMovements, MovementTaxi } from './utils/movements'
import { todayISO } from './utils/dates'
import { pageFromPath, pathForPage } from './utils/routes'
import { LanguageProvider } from './contexts/LanguageContext'
import { DataErrorsProvider } from './contexts/DataErrorsContext'
import DataErrorBanner from './components/layout/DataErrorBanner'
import { useAdminLang } from './hooks/useAdminLang'
import { startLoading, stopLoading } from './lib/loadingTracker'
import { startUsageTracking, trackView } from './lib/usageTracker'

// Everything past the first screen is fetched when it is actually opened.
// Before this, one bundle held the whole app: a guest opening a taxi or client
// share link downloaded the booking wizard, the accounting screens and the
// management tabs to read a single page — on a phone, on the beach. And the
// admin downloaded all eight share pages they will never open. Login, Home and
// the navigation stay eager: they are the first paint, so splitting them would
// only add a flash.
const PlanningView              = lazy(() => import('./components/planning/PlanningView'))
const BookingsPage              = lazy(() => import('./pages/BookingsPage'))
const ClientsPage               = lazy(() => import('./pages/ClientsPage'))
const ManagementPage            = lazy(() => import('./pages/ManagementPage'))
const TaxiPage                  = lazy(() => import('./pages/TaxiPage'))
const EquipmentPage             = lazy(() => import('./pages/EquipmentPage'))
const DocumentsPage             = lazy(() => import('./pages/DocumentsPage'))
const AccountingPage            = lazy(() => import('./pages/AccountingPage'))
import type { AccountingFocus } from './pages/AccountingPage'
const ActivitiesPage            = lazy(() => import('./pages/ActivitiesPage'))
const RequestsPage              = lazy(() => import('./pages/RequestsPage'))
// One loader per share link type: used by lazy() below AND by the prefetch at
// the share token, so both resolve to the very same module.
const SHARE_PAGES = {
  forecast:          () => import('./pages/ForecastSharePage'),
  taxi:              () => import('./pages/TaxiSharePage'),
  client:            () => import('./pages/ClientSharePage'),
  driver:            () => import('./pages/DriverSharePage'),
  taxi_manager:      () => import('./pages/TaxiManagerSharePage'),
  activity_provider: () => import('./pages/ActivityProviderSharePage'),
  booking_form:      () => import('./pages/BookingFormPage'),
  enquiry_form:      () => import('./pages/EnquiryFormPage'),
  restaurant:        () => import('./pages/RestaurantSharePage'),
  partner_hotel:     () => import('./pages/PartnerHotelSharePage'),
  palmeiras:         () => import('./pages/PalmeirasSharePage'),
  instructor:        () => import('./pages/InstructorSharePage'),
  walkin:            () => import('./pages/WalkInSharePage'),
  quote:             () => import('./pages/QuoteSharePage'),
} satisfies Record<SharedLinkType, () => Promise<unknown>>
const ForecastSharePage         = lazy(SHARE_PAGES.forecast)
const TaxiSharePage             = lazy(SHARE_PAGES.taxi)
const ClientSharePage           = lazy(SHARE_PAGES.client)
const DriverSharePage           = lazy(SHARE_PAGES.driver)
const TaxiManagerSharePage      = lazy(SHARE_PAGES.taxi_manager)
const ActivityProviderSharePage = lazy(SHARE_PAGES.activity_provider)
const BookingFormPage           = lazy(SHARE_PAGES.booking_form)
const EnquiryFormPage           = lazy(SHARE_PAGES.enquiry_form)
const RestaurantSharePage       = lazy(SHARE_PAGES.restaurant)
const PartnerHotelSharePage     = lazy(SHARE_PAGES.partner_hotel)
const PalmeirasSharePage        = lazy(SHARE_PAGES.palmeiras)
const InstructorSharePage       = lazy(SHARE_PAGES.instructor)
const WalkInSharePage           = lazy(SHARE_PAGES.walkin)
const QuoteSharePage            = lazy(SHARE_PAGES.quote)
// Not lazy: ⌘K must answer instantly, and a chunk fetched on first keystroke
// would make the palette feel broken on a bad connection.
import GlobalSearch from './components/common/GlobalSearch'
import Notifications from './components/common/Notifications'
import ConfirmHost from './components/common/ConfirmHost'
import SharedFooter from './components/common/SharedFooter'
import type { SharedLink, SharedLinkType } from './types/database'
import { notifyError } from './lib/notify'

/** Shown while a page's chunk is on its way. Same look as the session check,
 *  so a slow connection reads as "still loading" rather than "broken". */
function PageLoading() {
  // A lazy chunk on its way counts as loading for the green bar too.
  useEffect(() => { startLoading(); return stopLoading }, [])
  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-950 flex items-center justify-center">
      <div className="text-gray-400 dark:text-gray-400 text-lg">Loading…</div>
    </div>
  )
}

// Page lives in pendingActions.ts — one declaration for the whole app.

// ── Public share token from URL (sync, module scope) ──────────────────────
const shareToken = new URLSearchParams(window.location.search).get('share')

// Which page to show is only known once resolve_share_token answers — but the
// token already says it: `<type>_<uuid>` (ManagementPage.generateToken and
// friends). Start downloading that page's code now, in parallel with the RPC,
// instead of after it: measured on PROD, the page chunk waited ~0.4 s for the
// RPC. A wrong guess costs one unused download; an unknown prefix, nothing.
if (shareToken) {
  const prefix = shareToken.replace(/_[0-9a-f]{8}-[0-9a-f-]{27}$/i, '')
  const type = prefix === 'activity' ? 'activity_provider' : prefix   // the one alias
  if (Object.hasOwn(SHARE_PAGES, type)) SHARE_PAGES[type as SharedLinkType]().catch(() => {})
}

// ────────────────────────────────────────────────────────────────────────────

function App() {
  // Owned here, not inside LanguageProvider: computePendingActions (below)
  // bakes the messages' language in at compute time, before the provider
  // even mounts, so it needs the same value the provider hands down — one
  // state, passed both ways, rather than two independent copies drifting.
  const { lang, setLang } = useAdminLang()
  const [session,     setSession]     = useState<Session | null | undefined>(undefined)
  // Read from the address, so a phone shortcut or a bookmark opens its page
  // directly (and survives the login screen in between).
  const [currentPage, setCurrentPage] = useState<Page>(() => pageFromPath(window.location.pathname))
  const [pendingEditBookingId, setPendingEditBookingId] = useState<string | null>(null)
  // Accounting opened on the Palmeiras tab from Home or the planning (2026-12-04)
  const [accountingFocus, setAccountingFocus] = useState<AccountingFocus | null>(null)
  // Where ⌘K sends you: the page changes AND the row opens, otherwise the
  // palette drops you on a list and the search has to be done twice.
  const [pendingClientId, setPendingClientId] = useState<string | null>(null)
  const [pendingEnquiryId, setPendingEnquiryId] = useState<string | null>(null)
  // Requests → "See on the planning": the grid opens with Prospects on, on this one.
  const [pendingProspectId, setPendingProspectId] = useState<string | null>(null)
  // A booking to open prefilled from an accepted quote (Requests → Quotes, step 3).
  const [pendingQuoteBooking, setPendingQuoteBooking] = useState<QuoteBookingStart | null>(null)
  const [searchOpen, setSearchOpen] = useState(false)
  // undefined = still checking, null = not found / no token
  const [sharedLink, setSharedLink]   = useState<SharedLink | null | undefined>(
    shareToken ? undefined : null
  )
  const [pendingActions, setPendingActions] = useState<PendingAction[]>([])
  // Les affaires classées : ce que gui a vu et traite ailleurs. Séparé des
  // alertes exprès — elles sont recalculées à chaque navigation, la liste des
  // classements ne bouge qu'ici, quand on clique.
  const [dismissals, setDismissals] = useState<Dismissal[]>([])
  const [followUps, setFollowUps] = useState<FollowUp[]>([])
  // Today → +6 days: who arrives, who leaves, which taxis run (Home).
  const [movements, setMovements] = useState<DayMovements[]>([])

  // The address follows the page, and Back / Forward follow the address. Every
  // way of changing page (nav, Home cards, ⌘K, "open booking" links) goes
  // through setCurrentPage, so syncing here covers them all. Only the path is
  // compared: a share link lives at `/?share=…` and must keep its query.
  useEffect(() => {
    const path = pathForPage(currentPage)
    if (window.location.pathname !== path) window.history.pushState(null, '', path)
  }, [currentPage])

  useEffect(() => {
    const onPop = () => setCurrentPage(pageFromPath(window.location.pathname))
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  // ⌘K / Ctrl-K opens the palette from anywhere. Bound on the window rather
  // than on a field so it works while a list is scrolled or a drawer is open.
  // Only while logged in: a guest on a share page has no palette, and stealing
  // their browser shortcut to open nothing would be pure loss.
  useEffect(() => {
    if (!session) return
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setSearchOpen(o => !o)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [session])

  useEffect(() => {
    // Get initial session
    supabase.auth.getSession().then(({ data }) => setSession(data.session))

    // Listen for sign in / sign out
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, s) => {
      setSession(s)
    })
    return () => subscription.unsubscribe()
  }, [])

  // Keyed on the user, not on the session object: on startup Supabase hands out
  // the session three times (storage read, INITIAL_SESSION, SIGNED_IN), each a
  // new object, and every load hanging off `session` ran three times in a row —
  // 21 requests instead of 7, slowing each other down (measured 2026-10-18).
  // The admin data below (pending actions, dismissals, usage counter) keys on
  // this. On a share link it stays null even when an admin is logged in on the
  // same browser: otherwise opening a client's link fired the Home page's seven
  // reads alongside the share page, and counted a Home view in the usage stats.
  const userId = shareToken ? null : (session?.user.id ?? null)

  // Usage counter (Options → Database → Usage): in-memory counts, one grouped
  // call when the app goes to the background. Declared before the page effect so
  // that on login `started` is already true when the first page is counted.
  useEffect(() => (userId ? startUsageTracking() : undefined), [userId])
  useEffect(() => { if (userId) trackView(currentPage) }, [userId, currentPage])

  // Load pending actions — on login, on coming back to Home, and when the app
  // is shown again (phone unlocked, tab back in front). Not on every page
  // change any more: each page loads its own data, and doubling it with these
  // six reads cost every navigation a second round of requests.
  const refreshPendingActions = useCallback(() => {
    if (!userId) return
    Promise.all([
      supabase.from('bookings').select('*, client:clients(first_name, last_name)'),
      supabase.from('payments').select('id, booking_id, date, is_verified, is_discount'),
      supabase.from('taxi_trips').select('id, booking_id, date, start_time, type, status, taxi_driver_id, nb_persons'),
      // Rows, not a head count: the same read now answers two questions — how
      // many forms are waiting, and which enquiry each one came from. Without
      // the second, a person who filled the whole form yesterday still showed up
      // as weeks of silence (utils/enquiries.ts, submissionsByEnquiry).
      supabase.from('form_submissions').select('id, status, submitted_at, payload').eq('status', 'pending'),
      // Whole rows rather than counts: "unqualified" and "silent" are decided in
      // one place, utils/enquiries.ts, and duplicating either as a SQL filter
      // here would let the Home page and the Requests table disagree.
      supabase.from('enquiries').select('id, name, status, party_size, arrival_month, arrival_date, departure_date, dates_approx, wants_lessons, wants_rental, wants_accommodation, last_contact_at, crm_error'),
      supabase.from('email_logs').select('booking_id, type, status, sent_at, created_at'),
      // One date, not the whole Palmeiras account (migration 2026-12-04d).
      supabase.rpc('palmeiras_open_since'),
    ]).then(([{ data: bookings }, { data: payments }, { data: taxis }, { data: submissions }, { data: enquiries }, { data: emailLogs }, { data: palmeirasOpenSince }]) => {
      const bkgs = (bookings ?? []) as Booking[]
      const pmts = (payments ?? []) as Payment[]
      const enqs = (enquiries ?? []) as Enquiry[]
      const subs = (submissions ?? []) as EnquirySubmission[]
      const formByEnquiry = submissionsByEnquiry(subs)
      const unlinked = (taxis ?? []).filter((t: { booking_id: string | null }) => !t.booking_id).length
      setMovements(computeMovements({ bookings: bkgs, taxis: (taxis ?? []) as MovementTaxi[] }, todayISO(), 7))
      const open = enqs.filter(e => !isSettled(e.status))
      setPendingActions(computePendingActions({
        bookings: bkgs, payments: pmts,
        taxiTripUnlinkedCount: unlinked,
        pendingFormSubmissionsCount: subs.length,
        unqualifiedEnquiriesCount: open.filter(e => !isQualified(e)).length,
        // Same rule as the Requests table and the follow-up list: a returned
        // form counts as news, so nobody is chased for a silence they ended.
        silentEnquiriesCount: open.filter(e =>
          silenceDays(lastSignOfEnquiry(e, formByEnquiry.get(e.id))) >= SILENCE_WARN_DAYS).length,
        crmFailedCount: enqs.filter(e => !!e.crm_error).length,
        emailLogs: (emailLogs ?? []) as { booking_id: string; type: string; status: string }[],
        palmeirasOpenSince: (palmeirasOpenSince as string | null) ?? null,
      }, lang))
      // Same rows, second question: not "what falls due soon" but "who has been
      // left hanging". Costs no extra query on purpose — a follow-up list that
      // slowed the Home page down would be turned off within a week.
      setFollowUps(computeFollowUps({
        enquiries: enqs,
        bookings: bkgs,
        touch: {
          payments: (payments ?? []) as { booking_id: string; date: string }[],
          emails: (emailLogs ?? []) as { booking_id: string; sent_at?: string | null; created_at?: string | null }[],
        },
        formByEnquiry,
      }, new Date(), lang))
    })
  }, [userId, lang])

  useEffect(() => { refreshPendingActions() }, [refreshPendingActions])

  // Coming back to Home (nav button, card, or the phone's Back) re-reads it.
  // The first render is left to the effect above, which already loads it.
  const prevPage = useRef(currentPage)
  useEffect(() => {
    if (currentPage === 'home' && prevPage.current !== 'home') refreshPendingActions()
    // Pages are swapped in place (no router), so the window keeps the previous
    // page's scroll: land at the top so the sub-menu is visible.
    if (prevPage.current !== currentPage) window.scrollTo({ top: 0, left: 0, behavior: 'auto' })
    prevPage.current = currentPage
  }, [currentPage]) // eslint-disable-line react-hooks/exhaustive-deps

  // The nav badges must not go stale while the app sits in the background.
  useEffect(() => {
    const onVisible = () => { if (document.visibilityState === 'visible') refreshPendingActions() }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [refreshPendingActions])

  // ── Affaire classée ───────────────────────────────────────────────────────
  // Une seule lecture par session : rien d'autre que cet écran n'écrit dans la
  // table, et les deux boutons mettent l'état à jour sans attendre le serveur.
  // `data ?? []` n'est pas de la prudence gratuite : tant que la migration
  // 2026-09-19b n'est pas passée sur la base, la requête répond une erreur —
  // la page d'accueil doit s'afficher quand même, simplement sans classement.
  const loadDismissals = useCallback(() => {
    if (!userId) return
    supabase.from('dismissed_actions').select('dismiss_key, up_to_count')
      .then(({ data }) => setDismissals((data ?? []) as Dismissal[]))
  }, [userId])

  useEffect(() => { loadDismissals() }, [loadDismissals])

  const closeAction = useCallback(async (a: PendingAction) => {
    setDismissals(ds => [
      ...ds.filter(d => d.dismiss_key !== a.dismissKey),
      { dismiss_key: a.dismissKey, up_to_count: a.dismissCount ?? null },
    ])
    const { error } = await supabase.from('dismissed_actions').upsert({
      dismiss_key: a.dismissKey,
      up_to_count: a.dismissCount ?? null,
      dismissed_at: new Date().toISOString(),
    }, { onConflict: 'dismiss_key' })
    // On remet la ligne en haut plutôt que de laisser croire qu'elle est rangée :
    // une alerte masquée par erreur est pire que pas de bouton du tout.
    if (error) { loadDismissals(); notifyError('Could not file this one — ' + error.message) }
  }, [loadDismissals])

  const reopenAction = useCallback(async (a: PendingAction) => {
    setDismissals(ds => ds.filter(d => d.dismiss_key !== a.dismissKey))
    const { error } = await supabase.from('dismissed_actions').delete().eq('dismiss_key', a.dismissKey)
    if (error) { loadDismissals(); notifyError('Could not reopen this one — ' + error.message) }
  }, [loadDismissals])

  useEffect(() => {
    if (!shareToken) return
    // anon has no SELECT on shared_links (token enumeration) — resolution goes
    // through the resolve_share_token() RPC, which needs the exact token.
    supabase
      .rpc('resolve_share_token', { p_token: shareToken })
      .maybeSingle()
      .then(({ data }) => setSharedLink((data as SharedLink | null) ?? null))
  }, [])

  // Still checking share token
  if (sharedLink === undefined) {
    return (
      <div className="min-h-screen bg-gray-50 dark:bg-gray-950 flex items-center justify-center">
        <div className="text-gray-400 dark:text-gray-400 text-lg">Loading…</div>
      </div>
    )
  }

  // Public share pages — no auth required
  if (sharedLink) {
    const sharePage =
      sharedLink.type === 'forecast'          ? <ForecastSharePage /> :
      sharedLink.type === 'taxi'              ? <TaxiSharePage /> :
      sharedLink.type === 'client'            ? <ClientSharePage bookingNumber={parseInt(sharedLink.params?.booking_number ?? '0')} /> :
      sharedLink.type === 'driver'            ? <DriverSharePage driverId={sharedLink.params?.driver_id ?? ''} /> :
      sharedLink.type === 'taxi_manager'      ? <TaxiManagerSharePage /> :
      sharedLink.type === 'activity_provider' ? <ActivityProviderSharePage providerId={sharedLink.params?.provider_id ?? ''} /> :
      // `enquiry_id` (+ name/email/phone/language snapshot) is present only on
      // a link generated from an enquiry — see EnquiryPanel.createFormLink.
      sharedLink.type === 'booking_form'      ? <BookingFormPage
                                                    enquiryId={sharedLink.params?.enquiry_id}
                                                    targetBookingId={sharedLink.params?.target_booking_id}
                                                    prefillName={sharedLink.params?.name}
                                                    prefillEmail={sharedLink.params?.email}
                                                    prefillPhone={sharedLink.params?.phone}
                                                    prefillLang={sharedLink.params?.language}
                                                  /> :
      sharedLink.type === 'enquiry_form'      ? <EnquiryFormPage /> :
      sharedLink.type === 'restaurant'        ? <RestaurantSharePage /> :
      sharedLink.type === 'partner_hotel'     ? <PartnerHotelSharePage hotelId={sharedLink.params?.hotel_id ?? ''} /> :
      sharedLink.type === 'palmeiras'         ? <PalmeirasSharePage /> :
      sharedLink.type === 'instructor'        ? <InstructorSharePage instructorId={sharedLink.params?.instructor_id ?? ''} /> :
      sharedLink.type === 'walkin'            ? <WalkInSharePage clientId={sharedLink.params?.client_id ?? ''} /> :
      sharedLink.type === 'quote'             ? <QuoteSharePage /> :
      null
    // An unknown type falls through to the normal app, exactly as before.
    // The credit footer goes under every share page except the enquiry form: that
    // one is an iframe inside the centre's own website, where a third-party
    // credit would sit in the middle of someone else's page.
    // `[&>div]:min-h-…` shrinks the page's own `min-h-screen` by the footer's 3rem
    // so the footer is on screen without scrolling when the page is short.
    if (sharePage) return (
      <RecoveryBoundary>
        <div className="[&>div]:min-h-[calc(100vh-3rem)]">
          <Suspense fallback={<PageLoading />}>{sharePage}</Suspense>
        </div>
        {sharedLink.type !== 'enquiry_form' && <SharedFooter />}
      </RecoveryBoundary>
    )
  }

  // Loading session
  if (session === undefined) {
    return (
      <div className="min-h-screen bg-gray-50 dark:bg-gray-950 flex items-center justify-center">
        <div className="text-gray-400 dark:text-gray-400 text-lg">Loading…</div>
      </div>
    )
  }

  // Not authenticated
  if (session === null) {
    return <LoginPage />
  }

  // Une affaire classée quitte le haut de la page ET les compteurs de la barre
  // de navigation : un badge rouge qui compte une ligne rangée plus bas
  // enverrait chercher quelque chose d'introuvable.
  const { open: openActions, closed: closedActions } = splitDismissed(pendingActions, dismissals)

  // Authenticated
  return (
    <LanguageProvider lang={lang} setLang={setLang}>
      <div className="min-h-screen bg-gray-50 dark:bg-gray-950">
        <Navigation currentPage={currentPage} onNavigate={setCurrentPage} onLogout={() => supabase.auth.signOut()} onSearch={() => setSearchOpen(true)} urgentCount={openActions.filter(a => a.priority === 'urgent').length} submissionsCount={openActions.filter(a => a.id === 'pending-submissions' || a.id === 'unqualified-enquiries').reduce((n, a) => n + (parseInt(a.message) || 0), 0)} />
        {/* Le fournisseur n'enveloppe QUE l'app admin : le bandeau nomme des
            tables et rend le message brut de Postgres. Les pages partagées, plus
            haut dans ce fichier, gardent le contexte inerte par défaut. */}
        <DataErrorsProvider>
        <main className="w-full">
          <DataErrorBanner />
          <RecoveryBoundary>
            <Suspense fallback={<PageLoading />}>
              {currentPage === 'home'       && (
                <HomePage
                  onNavigate={(p, tab) => { if (tab) setAccountingFocus({ tab }); setCurrentPage(p) }}
                  pendingActions={openActions}
                  closedActions={closedActions}
                  onCloseAction={closeAction}
                  onReopenAction={reopenAction}
                  followUps={followUps}
                  movements={movements}
                  onOpenFollowUp={(f) => {
                    if (f.kind === 'enquiry') { setPendingEnquiryId(f.targetId); setCurrentPage('requests') }
                    else { setPendingEditBookingId(f.targetId); setCurrentPage('bookings') }
                  }}
                />
              )}
              {currentPage === 'planning'   && <PlanningView onOpenBooking={(id) => { setPendingEditBookingId(id); setCurrentPage('bookings') }}
                initialProspectId={pendingProspectId} onProspectOpened={() => setPendingProspectId(null)}
                onOpenEnquiry={id => { setPendingEnquiryId(id); setCurrentPage('requests') }}
                onStartBooking={start => { setPendingQuoteBooking(start); setCurrentPage('bookings') }}
                onOpenPalmeiras={bungalow => { setAccountingFocus({ tab: 'palmeiras', bungalow }); setCurrentPage('accounting') }} />}
              {currentPage === 'bookings'   && <BookingsPage initialEditBookingId={pendingEditBookingId} onEditOpened={() => setPendingEditBookingId(null)}
                quoteBooking={pendingQuoteBooking} onQuoteBookingOpened={() => setPendingQuoteBooking(null)} />}
              {currentPage === 'clients'    && <ClientsPage onNavigate={setCurrentPage} initialClientId={pendingClientId} onClientOpened={() => setPendingClientId(null)} />}
              {currentPage === 'management' && <ManagementPage />}
              {currentPage === 'equipment'  && <EquipmentPage />}
              {currentPage === 'taxis'      && <TaxiPage onOpenBooking={(id) => { setPendingEditBookingId(id); setCurrentPage('bookings') }} />}
              {currentPage === 'documents'  && <DocumentsPage />}
              {currentPage === 'accounting' && <AccountingPage onOpenBooking={(id) => { setPendingEditBookingId(id); setCurrentPage('bookings') }}
                focus={accountingFocus} onFocusUsed={() => setAccountingFocus(null)} />}
              {currentPage === 'activities' && <ActivitiesPage />}
              {currentPage === 'requests'   && <RequestsPage initialEnquiryId={pendingEnquiryId} onEnquiryOpened={() => setPendingEnquiryId(null)}
                onShowOnPlanning={id => { setPendingProspectId(id); setCurrentPage('planning') }}
                onStartBooking={start => { setPendingQuoteBooking(start); setCurrentPage('bookings') }}
                onOpenBooking={id => { setPendingEditBookingId(id); setCurrentPage('bookings') }} />}
            </Suspense>
          </RecoveryBoundary>
        </main>
        </DataErrorsProvider>
        <Notifications />
        <ConfirmHost />

        <GlobalSearch
          open={searchOpen}
          onClose={() => setSearchOpen(false)}
          onGo={(t) => {
            if (t.kind === 'client')  { setPendingClientId(t.id);     setCurrentPage('clients') }
            if (t.kind === 'booking') { setPendingEditBookingId(t.id); setCurrentPage('bookings') }
            if (t.kind === 'enquiry') { setPendingEnquiryId(t.id);    setCurrentPage('requests') }
          }}
        />
      </div>
    </LanguageProvider>
  )
}

export default App
