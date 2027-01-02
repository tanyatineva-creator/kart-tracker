import test from 'node:test'
import assert from 'node:assert/strict'
import { dedupeLaps, estimateRaceStartFromFirstLiveLap, mergeLaps } from './laps.js'
import { buildLapChartData, selectChartLaps } from './lapChart.js'

test('dedupeLaps removes repeated lap numbers across duplicate ids', () => {
  const laps = [
    { id: 1, kartNumber: '42', lapNumber: 3, lapTimeMs: 60000 },
    { id: 2, kartNumber: '42', lapNumber: 3, lapTimeMs: 60001 },
  ]

  assert.deepEqual(dedupeLaps(laps).map(lap => lap.id), [2])
})

test('mergeLaps replaces an SSE lap with the same session lap key', () => {
  const existing = { id: 1, kartNumber: '42', lapNumber: 4, pitLap: false }
  const incoming = { id: 2, kartNumber: '42', lapNumber: 4, pitLap: true }

  assert.deepEqual(mergeLaps([existing], incoming), [incoming])
})

test('estimates race start only from a valid live first lap', () => {
  assert.equal(
    estimateRaceStartFromFirstLiveLap({
      lapNumber: 1,
      timestamp: '2027-01-02T09:01:00.000Z',
      lapTimeMs: 60_000,
    }),
    '2027-01-02T09:00:00.000Z'
  )
  assert.equal(estimateRaceStartFromFirstLiveLap({
    lapNumber: 2,
    timestamp: '2027-01-02T09:01:00.000Z',
    lapTimeMs: 60_000,
  }), null)
})

test('lap chart limits and pit markers are deterministic', () => {
  const laps = [
    { lapNumber: 1, lapTimeMs: 60000, pitLap: false },
    { lapNumber: 2, lapTimeMs: 61000, pitLap: true },
  ]
  assert.deepEqual(selectChartLaps(laps, 1), [laps[1]])
  assert.deepEqual(buildLapChartData(laps), [
    { lap: 1, time: 60000, pit: null },
    { lap: 2, time: null, pit: 61000 },
  ])
})
