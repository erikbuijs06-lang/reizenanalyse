import { useEffect, useMemo, useState } from 'react'
import { db } from '../db'
import type { JourneyEdit, JournalStep, Photo, Trip, Visit } from '../types'
import { useAchievementData } from '../achievements/useAchievementData'
import { applyJourneyEdits, detectJourneys, guessHome, withPolarsteps, type Journey } from '../journeys'
import { journeyTitle } from './placeName'
import { date } from './format'

/** Je reizen (herkend, uit Polarsteps en met je eigen aanpassingen), met een titel per reis. */
export function useJourneyList(allTrips: Trip[], dataVersion: number) {
  const { data } = useAchievementData(allTrips, dataVersion)
  const [visits, setVisits] = useState<Visit[]>([])
  const [photos, setPhotos] = useState<Photo[]>([])
  const [steps, setSteps] = useState<JournalStep[]>([])
  const [edits, setEdits] = useState<JourneyEdit[]>([])
  const [loaded, setLoaded] = useState(false)
  useEffect(() => {
    Promise.all([
      db.visits.toArray().then((v) => setVisits(v as Visit[])),
      db.photos.orderBy('takenAt').toArray().then(setPhotos),
      db.steps.orderBy('start').toArray().then(setSteps).catch(() => {}),
      db.journeyEdits.toArray().then(setEdits).catch(() => {}),
    ]).then(() => setLoaded(true))
  }, [dataVersion])
  const home = useMemo(() => (data ? data.extremes.home ?? guessHome(allTrips, data.points) : undefined), [data, allTrips])
  const journeys = useMemo(() => applyJourneyEdits(withPolarsteps(detectJourneys(allTrips, visits, home, photos, data?.points), steps, allTrips, photos, home), edits, allTrips, photos, home)
    .sort((a, b) => b.from - a.from), [allTrips, visits, home, photos, data, steps, edits])
  const titleOf = (j: Journey) => j.name ?? (data ? journeyTitle(j, data.regionsData) : `Reis van ${date(j.from)}`)
  return { journeys, titleOf, photos, home, ready: loaded && !!data }
}
