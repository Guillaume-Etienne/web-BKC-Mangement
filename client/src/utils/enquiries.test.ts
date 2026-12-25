import { describe, it, expect } from 'vitest'
import {
  silenceDays, silenceTone, fmtArrivalMonth, fmtWhen, isSettled, isQualified,
  monthBand, groupByArrivalMonth, matchesSearch, findCandidateEnquiries, SILENCE_WARN_DAYS,
  submissionsByEnquiry, lastSignOfEnquiry, type EnquirySubmission,
} from './enquiries'
import type { Enquiry } from '../types/database'

function mkEnquiry(over: Partial<Enquiry> = {}): Enquiry {
  return {
    id: 'e1', created_at: '2026-08-01T10:00:00Z', channel: 'form',
    name: 'Muller', email: null, phone: null, language: 'en', message: null,
    source_id: null, source_other: null,
    party_size: null, arrival_month: null,
    wants_lessons: false, wants_rental: false, wants_accommodation: false,
    budget_eur: null, status: 'new', lost_reason: null,
    last_contact_at: '2026-08-01T10:00:00Z',
    client_id: null, booking_id: null, form_submission_id: null,
    crm_synced_at: null, crm_error: null,
    ...over,
  }
}

describe('silenceDays', () => {
  const now = new Date('2026-08-14T12:00:00Z')

  it('counts whole days since the last exchange', () => {
    expect(silenceDays('2026-08-14T11:00:00Z', now)).toBe(0)
    expect(silenceDays('2026-08-13T11:00:00Z', now)).toBe(1)
    expect(silenceDays('2026-08-04T12:00:00Z', now)).toBe(10)
  })

  it('never goes negative when a contact is dated in the future', () => {
    expect(silenceDays('2026-09-01T00:00:00Z', now)).toBe(0)
  })
})

describe('silenceTone', () => {
  it('stays quiet below the threshold and escalates past it', () => {
    expect(silenceTone(SILENCE_WARN_DAYS - 1)).toContain('gray')
    expect(silenceTone(SILENCE_WARN_DAYS)).toContain('amber')
    expect(silenceTone(SILENCE_WARN_DAYS * 2)).toContain('red')
  })
})

describe('fmtArrivalMonth', () => {
  it('renders a month, never a day', () => {
    expect(fmtArrivalMonth('2027-02')).toBe('Feb 2027')
    expect(fmtArrivalMonth('2026-12')).toBe('Dec 2026')
  })
  it('shows a dash when nobody said when', () => {
    expect(fmtArrivalMonth(null)).toBe('—')
  })
  it('returns junk unchanged rather than inventing a date', () => {
    expect(fmtArrivalMonth('2027-13')).toBe('2027-13')
    expect(fmtArrivalMonth('nope')).toBe('nope')
  })
})

describe('isSettled', () => {
  it('treats won and lost as out of the working list', () => {
    expect(isSettled('won')).toBe(true)
    expect(isSettled('lost')).toBe(true)
    expect(isSettled('new')).toBe(false)
    expect(isSettled('talking')).toBe(false)
    expect(isSettled('waiting')).toBe(false)
  })
})

describe('isQualified', () => {
  it('is false on a fresh enquiry — that is the day’s pile, not an error', () => {
    expect(isQualified(mkEnquiry({ message: 'Hi, any room in February?' }))).toBe(false)
  })
  it('turns true as soon as gui fills anything', () => {
    expect(isQualified(mkEnquiry({ party_size: 4 }))).toBe(true)
    expect(isQualified(mkEnquiry({ arrival_month: '2027-02' }))).toBe(true)
    expect(isQualified(mkEnquiry({ wants_rental: true }))).toBe(true)
  })
  it('is not fooled by a budget alone', () => {
    // A budget without a size or a date is not a qualified enquiry: it is a
    // number typed in passing, and the row still needs reading.
    expect(isQualified(mkEnquiry({ budget_eur: 1500 }))).toBe(false)
  })
})

// ─── The scannable table (step 2) ─────────────────────────────────────────────

describe('monthBand', () => {
  it('spans from the earliest arrival to the latest, gaps included', () => {
    // The empty months are the point: scanning the column shows where the
    // season is thin, which a list of dates never tells you.
    expect(monthBand(['2026-12', '2027-03', '2027-01'])).toEqual(
      ['2026-12', '2027-01', '2027-02', '2027-03'])
  })
  it('crosses a year boundary', () => {
    expect(monthBand(['2026-11', '2027-02'])).toEqual(
      ['2026-11', '2026-12', '2027-01', '2027-02'])
  })
  it('ignores enquiries with no month', () => {
    expect(monthBand([null, '2027-02', null])).toEqual(['2027-02'])
  })
  it('is empty when nobody has said when', () => {
    expect(monthBand([null, null])).toEqual([])
  })
  it('refuses to stretch to a hundred cells for one stray year', () => {
    expect(monthBand(['2026-09', '2035-01']).length).toBe(14)
  })
})

describe('groupByArrivalMonth', () => {
  const list = [
    mkEnquiry({ id: 'a', arrival_month: '2027-02', party_size: 4, last_contact_at: '2026-08-10T00:00:00Z' }),
    mkEnquiry({ id: 'b', arrival_month: '2027-02', party_size: 2, status: 'won', last_contact_at: '2026-08-01T00:00:00Z' }),
    mkEnquiry({ id: 'c', arrival_month: null, party_size: null }),
    mkEnquiry({ id: 'd', arrival_month: '2026-12', party_size: 3 }),
  ]

  it('puts the undated group first — that is the day’s pile, not the leftovers', () => {
    expect(groupByArrivalMonth(list).map(g => g.key)).toEqual([null, '2026-12', '2027-02'])
  })

  it('carries totals on the group, so a collapsed header still says something', () => {
    const feb = groupByArrivalMonth(list).find(g => g.key === '2027-02')!
    expect(feb.items).toHaveLength(2)
    expect(feb.people).toBe(6)
    expect(feb.won).toBe(1)
  })

  it('sorts inside a group by silence, longest first', () => {
    const feb = groupByArrivalMonth(list).find(g => g.key === '2027-02')!
    expect(feb.items.map(e => e.id)).toEqual(['b', 'a'])
  })
})

describe('matchesSearch', () => {
  const e = mkEnquiry({
    name: 'Müller', email: 'muller@example.com',
    message: 'We are four in February', source_other: 'a friend who came in 2024',
  })

  it('matches an empty query', () => {
    expect(matchesSearch(e, [], '   ')).toBe(true)
  })
  it('ignores case and accents — typing "muller" finds "Müller"', () => {
    expect(matchesSearch(e, [], 'muller')).toBe(true)
    expect(matchesSearch(e, [], 'MÜLLER')).toBe(true)
  })
  it('searches the message and the notes, not just the name', () => {
    expect(matchesSearch(e, [], 'february')).toBe(true)
    expect(matchesSearch(e, ['called them, waiting on flights'], 'flights')).toBe(true)
  })
  it('searches how they said they found us', () => {
    expect(matchesSearch(e, [], 'friend')).toBe(true)
  })
  it('says no when it is not there', () => {
    expect(matchesSearch(e, ['nothing here'], 'kitesurf')).toBe(false)
  })
})

describe('findCandidateEnquiries', () => {
  const anna  = mkEnquiry({ id: 'anna',  name: 'Anna Schmidt', email: 'anna@example.com' })
  const other = mkEnquiry({ id: 'other', name: 'Tom Wilson',   email: 'tom@example.com' })
  const won   = mkEnquiry({ id: 'won',   name: 'Anna Schmidt', email: 'anna@example.com', status: 'won' })
  const taken = mkEnquiry({ id: 'taken', name: 'Lena K.', email: 'lena@example.com', form_submission_id: 'sub1' })

  it('matches on email first — the only near-identifier here', () => {
    const m = findCandidateEnquiries({ email: 'ANNA@example.com', name: 'A. S.' }, [other, anna])
    expect(m.map(x => x.enquiry.id)).toEqual(['anna'])
    expect(m[0].reason).toBe('email')
  })

  it('falls back to the name, flagged as the weaker reason', () => {
    const m = findCandidateEnquiries({ email: 'new-address@example.com', name: 'Anna Schmidt' }, [anna, other])
    expect(m).toHaveLength(1)
    expect(m[0]).toMatchObject({ reason: 'name' })
  })

  it('never proposes the same enquiry twice', () => {
    const m = findCandidateEnquiries({ email: 'anna@example.com', name: 'Anna Schmidt' }, [anna])
    expect(m).toHaveLength(1)
  })

  it('ignores enquiries already settled or already attached', () => {
    // Tying a fresh request to a stay that already happened would hang the new
    // booking off the wrong record.
    expect(findCandidateEnquiries({ email: 'anna@example.com', name: 'Anna Schmidt' }, [won])).toEqual([])
    expect(findCandidateEnquiries({ email: 'lena@example.com', name: 'Lena K.' }, [taken])).toEqual([])
  })

  it('does not match on a name too short to mean anything', () => {
    expect(findCandidateEnquiries({ email: '', name: 'Jo' }, [anna, other])).toEqual([])
  })

  it('returns nothing rather than guessing when there is nothing to go on', () => {
    expect(findCandidateEnquiries({ email: null, name: null }, [anna, other])).toEqual([])
  })
})

describe('submissionsByEnquiry / lastSignOfEnquiry', () => {
  function mkSub(over: Partial<EnquirySubmission> = {}): EnquirySubmission {
    return {
      id: 's1', status: 'pending', submitted_at: '2026-09-11T13:22:03Z',
      payload: { enquiry_id: 'e1' },
      ...over,
    }
  }

  it('indexes a submission by the enquiry it rode in on', () => {
    const m = submissionsByEnquiry([mkSub()])
    expect(m.get('e1')?.id).toBe('s1')
  })

  it('ignores a submission that carries no enquiry_id', () => {
    expect(submissionsByEnquiry([mkSub({ payload: {} })]).size).toBe(0)
  })

  it('ignores a rejected submission — gui looked and said no', () => {
    expect(submissionsByEnquiry([mkSub({ status: 'rejected' })]).size).toBe(0)
  })

  it('keeps the most recent when someone sends the form twice', () => {
    const m = submissionsByEnquiry([
      mkSub({ id: 'old', submitted_at: '2026-09-01T10:00:00Z' }),
      mkSub({ id: 'new', submitted_at: '2026-09-11T13:22:03Z' }),
    ])
    expect(m.get('e1')?.id).toBe('new')
  })

  it('the returned form counts as the last sign of life', () => {
    const e = mkEnquiry({ last_contact_at: '2026-09-01T09:23:10Z' })
    expect(lastSignOfEnquiry(e, mkSub())).toBe('2026-09-11T13:22:03Z')
  })

  it('but never rewinds time: an exchange after the form still wins', () => {
    const e = mkEnquiry({ last_contact_at: '2026-09-12T08:00:00Z' })
    expect(lastSignOfEnquiry(e, mkSub())).toBe('2026-09-12T08:00:00Z')
  })

  it('falls back to last_contact_at when no form came back', () => {
    const e = mkEnquiry({ last_contact_at: '2026-09-01T09:23:10Z' })
    expect(lastSignOfEnquiry(e, undefined)).toBe('2026-09-01T09:23:10Z')
  })

  // The case that started this: a guest wrote on 01/09, filled the whole booking
  // form on 11/09, and the Requests list still called her 11 days silent.
  it('silence is counted from the form, not from the first message', () => {
    const e = mkEnquiry({ last_contact_at: '2026-09-01T09:23:10Z' })
    const now = new Date('2026-09-12T12:00:00Z')
    expect(silenceDays(e.last_contact_at, now)).toBe(11)
    expect(silenceDays(lastSignOfEnquiry(e, mkSub()), now)).toBe(0)
  })
})

describe('fmtWhen', () => {
  const at = (arrival_date: string | null, departure_date: string | null, dates_approx = false) =>
    fmtWhen(mkEnquiry({ arrival_month: '2027-02', arrival_date, departure_date, dates_approx }))
  it('says the days when they are known, the month otherwise', () => {
    expect(at(null, null)).toBe('Feb 2027')
    expect(at('2027-02-15', '2027-02-24')).toBe('15 → 24 Feb 2027')
    expect(at('2027-02-22', '2027-03-02', true)).toBe('~ 22 Feb → 2 Mar 2027')
    expect(at('2026-12-28', '2027-01-03')).toBe('28 Dec 2026 → 3 Jan 2027')
    expect(at('2027-02-15', null)).toBe('from 15 Feb 2027')
  })
})
