import test from 'node:test'
import assert from 'node:assert/strict'
import {
  applyRainAwareStrategy,
  estimatePitLapLoss,
  generateStrategy,
  getEffectiveRaceRules,
  getPlanDriverTimeLimits,
  getScheduleRows,
  TRACKS,
  validateStrategy,
} from './strategy.js'
import {
  getCurrentForecastHour,
  getWeatherAt,
  getWeatherSymbol,
  normalizeWeatherForecast,
  parseVenueLocalDateTime,
} from './weather.js'

function makePlan(overrides = {}) {
  return {
    durationHours: 4,
    category: 'PRO',
    trackId: 'haskovo',
    minPlannedStint: 10,
    directionRestartMinutes: 120,
    drivers: [
      { id: 'd1', name: 'Alex' },
      { id: 'd2', name: 'Sam' },
    ],
    karts: [
      { id: 'k1', name: '#1', lapSeconds: '58.2' },
      { id: 'k2', name: '#2', lapSeconds: '59.1' },
    ],
    stints: [],
    ...overrides,
  }
}

test('generates a race-length plan within stint, stop, and kart-change rules', () => {
  const plan = makePlan()
  plan.stints = generateStrategy(plan)

  const result = validateStrategy(plan)
  assert.deepEqual(result.errors, [])
  assert.equal(plan.stints.length - 1, 8)
  assert.ok(Math.abs(result.scheduledMinutes - 240) < 0.01)
  assert.ok(plan.stints.every(stint => stint.durationMinutes <= 40))
  assert.notEqual(plan.stints[0].kartId, plan.stints[1].kartId)
})

test('assigns more drive time to faster karts while respecting the first-stint cap', () => {
  const plan = makePlan({
    durationHours: 6,
    category: 'SILVER',
    karts: [
      { id: 'slow', name: '#slow', lapSeconds: '62.0' },
      { id: 'fast', name: '#fast', lapSeconds: '58.0' },
    ],
  })
  plan.stints = generateStrategy(plan)

  const fastMinutes = plan.stints
    .filter(stint => stint.kartId === 'fast')
    .reduce((sum, stint) => sum + stint.durationMinutes, 0)
  const slowMinutes = plan.stints
    .filter(stint => stint.kartId === 'slow')
    .reduce((sum, stint) => sum + stint.durationMinutes, 0)
  assert.ok(fastMinutes > slowMinutes)
  assert.equal(plan.stints[0].durationMinutes, 30)
  assert.ok(plan.stints.every((stint, index) => index === 0 || stint.durationMinutes <= 40))
  assert.ok(plan.stints.every((stint, index) => index === 0 || stint.driverId !== plan.stints[index - 1].driverId))
})

test('adds stops when needed to satisfy per-driver maximum driving time', () => {
  const plan = makePlan({
    durationHours: 6,
    category: 'PRO',
    drivers: Array.from({ length: 5 }, (_, index) => ({ id: `driver-${index}`, name: `Driver ${index + 1}` })),
    directionRestartMinutes: 180,
  })
  plan.stints = generateStrategy(plan)

  const result = validateStrategy(plan)
  assert.deepEqual(result.errors, [])
  assert.ok(plan.stints.length - 1 >= result.requiredStops)
  assert.ok([...result.driverTotals.values()].every(total => total <= 75))
})

test('puts the final partial allocation in the last stint instead of an earlier slot', () => {
  const plan = makePlan({
    durationHours: 6,
    category: 'PRO',
    directionRestartMinutes: 180,
  })
  plan.stints = generateStrategy(plan)

  const result = validateStrategy(plan)

  assert.deepEqual(result.errors, [])
  assert.equal(plan.stints.length, 14)
  assert.equal(plan.stints[7].durationMinutes, 10)
  assert.ok(plan.stints.at(-1).durationMinutes > 10)
})

test('enforces the official ten-minute minimum for 12-hour stints', () => {
  const plan = makePlan({
    durationHours: 12,
    category: 'GOLD',
    minPlannedStint: 1,
  })
  const pitSeconds = TRACKS.find(track => track.id === plan.trackId).minPitSeconds
  plan.stints = [
    { id: 's1', driverId: 'd1', kartId: 'k1', durationMinutes: 9 },
    { id: 's2', driverId: 'd2', kartId: 'k2', durationMinutes: 708 - pitSeconds / 60 - 9 },
  ]

  const result = validateStrategy(plan)
  assert.ok(result.errors.some(error => error.includes('official 10-minute minimum')))
})

test('generates a manual-category strategy using saved rule overrides without kart changes', () => {
  const plan = makePlan({
    durationHours: 2,
    blueprintId: 'manual',
    category: 'Category',
    ruleOverrides: {
      mandatoryStops: 1,
      maxStintMinutes: 120,
      firstStintMaxMinutes: 120,
      minDrivers: 2,
      maxDrivers: 2,
      changeDriverEveryStop: true,
      minimumPitTimeSeconds: 60,
      changeKartEveryStop: false,
    },
    drivers: [
      { id: 'd1', name: 'Alex' },
      { id: 'd2', name: 'Sam' },
    ],
    karts: [],
  })

  plan.stints = generateStrategy(plan)

  assert.equal(getEffectiveRaceRules(plan).requiredChanges.Category, 1)
  assert.equal(getEffectiveRaceRules(plan).maxConsecutiveStintsPerDriver, 1)
  assert.equal(getPlanDriverTimeLimits(plan, 2).maximum, 0)
  assert.equal(plan.stints.length, 2)
  assert.deepEqual(validateStrategy(plan).errors, [])
  assert.ok(Math.abs(validateStrategy(plan).scheduledMinutes - 120) < 0.01)
})

test('only shifts pit stops into race hours above 66% rain probability', () => {
  const plan = makePlan({ raceStartLocal: '2026-04-04T08:12' })
  plan.stints = generateStrategy(plan, { balanceRemainderToFinal: false })
  const pitMinutes = TRACKS.find(track => track.id === plan.trackId).minPitSeconds / 60
  const boundary = getScheduleRows(plan.stints, pitMinutes)[5].pitEntryMinutes
  const raceStart = parseVenueLocalDateTime(plan.raceStartLocal, 'Europe/Sofia')
  const nearBoundaryHour = Math.round((raceStart + (boundary + 10) * 60_000) / 3_600_000) * 3_600_000
  const forecast = makeForecast(raceStart, [nearBoundaryHour], 66)

  const result = applyRainAwareStrategy(plan, forecast)

  assert.deepEqual(result.adjustments, [])
})

test('estimates pit time lost in dry and wet lap equivalents', () => {
  const dryLoss = estimatePitLapLoss(135, 53.5)
  const wetLoss = estimatePitLapLoss(135, 90)

  assert.ok(Math.abs((dryLoss - wetLoss) - 1.0233644859813085) < 1e-10)
  assert.equal(estimatePitLapLoss(135, 0), null)
})

test('shifts a pit toward forecast rain later without violating race rules', () => {
  const plan = makePlan({ raceStartLocal: '2026-04-04T08:12' })
  plan.stints = generateStrategy(plan, { balanceRemainderToFinal: false })
  const pitMinutes = TRACKS.find(track => track.id === plan.trackId).minPitSeconds / 60
  const boundary = getScheduleRows(plan.stints, pitMinutes)[5].pitEntryMinutes
  const raceStart = parseVenueLocalDateTime(plan.raceStartLocal, 'Europe/Sofia')
  const wetHour = Math.round((raceStart + (boundary + 10) * 60_000) / 3_600_000) * 3_600_000
  const forecast = makeForecast(raceStart, [wetHour])

  const result = applyRainAwareStrategy(plan, forecast)
  const updatedBoundary = getScheduleRows(result.stints, pitMinutes)[5].pitEntryMinutes

  assert.ok(result.adjustments.some(adjustment => adjustment.stop === 6 && adjustment.toTimestamp > adjustment.fromTimestamp))
  assert.ok(updatedBoundary > boundary)
  assert.deepEqual(validateStrategy({ ...plan, stints: result.stints }).errors, [])
})

test('moves the first pit into early rain before the forecast dries', () => {
  const plan = makePlan({ raceStartLocal: '2026-04-04T08:55' })
  plan.stints = generateStrategy(plan, { balanceRemainderToFinal: false })
  const pitMinutes = TRACKS.find(track => track.id === plan.trackId).minPitSeconds / 60
  const boundary = getScheduleRows(plan.stints, pitMinutes)[0].pitEntryMinutes
  const raceStart = parseVenueLocalDateTime(plan.raceStartLocal, 'Europe/Sofia')
  const wetHour = Math.round((raceStart + (boundary - 10) * 60_000) / 3_600_000) * 3_600_000
  const forecast = makeForecast(raceStart, [wetHour])

  const result = applyRainAwareStrategy(plan, forecast)
  const updatedBoundary = getScheduleRows(result.stints, pitMinutes)[0].pitEntryMinutes

  assert.ok(result.adjustments.some(adjustment => adjustment.stop === 1 && adjustment.toTimestamp < adjustment.fromTimestamp))
  assert.ok(updatedBoundary < boundary)
  assert.deepEqual(validateStrategy({ ...plan, stints: result.stints }).errors, [])
})

test('uses the saved race city timezone for rain adjustments while keeping the selected track rules', () => {
  const plan = makePlan({ raceStartLocal: '2026-04-04T08:12' })
  plan.stints = generateStrategy(plan, { balanceRemainderToFinal: false })
  const location = {
    city: 'New York',
    latitude: 40.7128,
    longitude: -74.006,
    timeZone: 'America/New_York',
  }
  const pitMinutes = TRACKS.find(track => track.id === plan.trackId).minPitSeconds / 60
  const boundary = getScheduleRows(plan.stints, pitMinutes)[5].pitEntryMinutes
  const raceStart = parseVenueLocalDateTime(plan.raceStartLocal, location.timeZone)
  const wetHour = Math.round((raceStart + (boundary + 10) * 60_000) / 3_600_000) * 3_600_000
  const forecast = makeForecast(raceStart, [wetHour])

  const result = applyRainAwareStrategy(plan, forecast, location)
  const updatedBoundary = getScheduleRows(result.stints, pitMinutes)[5].pitEntryMinutes

  assert.ok(result.adjustments.some(adjustment => adjustment.stop === 6 && adjustment.toTimestamp > adjustment.fromTimestamp))
  assert.ok(updatedBoundary > boundary)
  assert.deepEqual(validateStrategy({ ...plan, stints: result.stints }).errors, [])
})

test('uses precipitation data and venue time zones when normalizing forecasts', () => {
  const forecast = normalizeWeatherForecast({
    hourly: {
      time: ['2026-04-04T05:00'],
      precipitation_probability: [90],
      precipitation: [1.2],
      weather_code: [61],
    },
  })

  assert.equal(forecast.hours[0].rainScore, 1)
  assert.equal(
    new Date(parseVenueLocalDateTime('2026-04-04T08:00', 'Europe/Sofia')).toISOString(),
    '2026-04-04T05:00:00.000Z'
  )
})

test('starts weather cards at the current whole hour and normalizes temperature', () => {
  const now = Date.UTC(2027, 0, 2, 9, 3, 42)
  const forecast = normalizeWeatherForecast({
    hourly: {
      time: ['2027-01-02T09:00'],
      temperature_2m: [12.6],
      precipitation_probability: [20],
      weather_code: [2],
    },
  })

  assert.equal(getCurrentForecastHour(now), Date.UTC(2027, 0, 2, 9, 0))
  assert.equal(forecast.hours[0].timestamp, Date.UTC(2027, 0, 2, 9, 0))
  assert.equal(forecast.hours[0].temperatureC, 12.6)
  assert.equal(getWeatherSymbol(forecast.hours[0].weatherCode), '🌤️')
})

test('treats missing hourly weather values as unavailable rather than dry', () => {
  const forecast = normalizeWeatherForecast({
    hourly: {
      time: ['2026-04-04T05:00'],
      precipitation_probability: [null],
      precipitation: [null],
      rain: [null],
      weather_code: [null],
    },
  })

  assert.equal(getWeatherAt(forecast, Date.parse('2026-04-04T05:00:00Z')), null)
})

function makeForecast(startTimestamp, wetHours, probability = 90) {
  const firstHour = Math.floor(startTimestamp / 3_600_000) * 3_600_000
  const timestamps = Array.from({ length: 12 }, (_, index) => firstHour + (index - 2) * 3_600_000)
  const wet = new Set(wetHours)
  return normalizeWeatherForecast({
    hourly: {
      time: timestamps.map(timestamp => new Date(timestamp).toISOString().slice(0, 16)),
      precipitation_probability: timestamps.map(timestamp => wet.has(timestamp) ? probability : 0),
      precipitation: timestamps.map(timestamp => wet.has(timestamp) ? 1 : 0),
      weather_code: timestamps.map(timestamp => wet.has(timestamp) ? 61 : 0),
    },
  })
}
