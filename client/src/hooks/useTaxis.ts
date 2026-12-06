import { useTable, type QueryState } from './useSupabase'
import type { TaxiDriver, TaxiTrip } from '../types/database'

export function useTaxiDrivers() {
  return useTable<TaxiDriver>('taxi_drivers', { order: 'name' })
}

export type TaxiTripsState = QueryState<TaxiTrip>

// Was a hand-written fetch (2026-03), older than the session cache of useTable
// (2026-10-18): the Taxis page was the one screen that showed "Loading…" again
// on every visit until its trips came back. Through useTable it shows the last
// known rows at once, re-reads in the background, and follows realtime — a
// driver set by the taxi manager now shows up without reloading.
export function useTaxiTrips(): TaxiTripsState {
  return useTable<TaxiTrip>('taxi_trips', { order: 'date', ascending: false })
}
