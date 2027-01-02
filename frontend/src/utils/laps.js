export function mergeLaps(existing, incoming) {
  const lapsByKey = new Map()
  for (const lap of existing) {
    lapsByKey.set(`${lap.kartNumber}\u001f${lap.lapNumber}`, lap)
  }
  lapsByKey.set(`${incoming.kartNumber}\u001f${incoming.lapNumber}`, incoming)
  return [...lapsByKey.values()].sort((left, right) => left.lapNumber - right.lapNumber)
}

export function dedupeLaps(laps) {
  const lapsByKey = new Map()
  for (const lap of laps) {
    lapsByKey.set(`${lap.kartNumber}\u001f${lap.lapNumber}`, lap)
  }
  return [...lapsByKey.values()].sort((left, right) => left.lapNumber - right.lapNumber)
}

export function estimateRaceStartFromFirstLiveLap(lap) {
  if (Number(lap?.lapNumber) !== 1 || !lap.timestamp) return null
  const timestamp = Date.parse(lap.timestamp)
  const lapTimeMs = Number(lap.lapTimeMs)
  if (!Number.isFinite(timestamp) || !Number.isFinite(lapTimeMs) || lapTimeMs <= 0) return null
  return new Date(timestamp - lapTimeMs).toISOString()
}
