import { useEffect, useState } from 'react'
import styles from './RaceSetup.module.css'

export function RaceSetup({
  setup,
  onSave,
  liveRaceStartEstimate = null,
  observedCategories = [],
}) {
  const [durationHours, setDurationHours] = useState(setup?.durationHours ?? 6)
  const [blueprintId, setBlueprintId] = useState(setup?.blueprintId ?? 'keb-2025')
  const [trackId, setTrackId] = useState(setup?.trackId ?? '')
  const [categoryOverrides, setCategoryOverrides] = useState(setup?.categoryOverrides ?? {})
  const [raceStartAt, setRaceStartAt] = useState(toDateTimeInput(setup?.raceStartAt))
  const [confirmedRaceStartAt, setConfirmedRaceStartAt] = useState(setup?.raceStartAt ?? null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)

  useEffect(() => {
    if (!setup) return
    setDurationHours(setup.durationHours)
    setBlueprintId(setup.blueprintId ?? 'keb-2025')
    setTrackId(setup.trackId ?? '')
    setCategoryOverrides(setup.categoryOverrides ?? {})
    setRaceStartAt(toDateTimeInput(setup.raceStartAt))
    setConfirmedRaceStartAt(setup.raceStartAt ?? null)
  }, [setup])

  function updateCategory(category, field, value) {
    const nextValue = field === 'changeDriverEveryStop' || field === 'changeKartEveryStop'
      ? value
      : Number(value)
    setCategoryOverrides(current => ({
      ...current,
      [category]: {
        ...current[category],
        [field]: nextValue,
        ...(field === 'changeDriverEveryStop'
          ? { maxConsecutiveStintsPerDriver: value
              ? 1
              : current[category]?.maxConsecutiveStintsPerDriver === 1 ? 2
                : current[category]?.maxConsecutiveStintsPerDriver ?? 2 }
          : {}),
      },
    }))
    setSaved(false)
  }

  function updateRule(field, value) {
    setCategoryOverrides(current => ({
      ...current,
      rules: {
        ...current.rules,
        [field]: field === 'changeKartEveryStop' ? value : Number(value),
      },
    }))
    setSaved(false)
  }

  function changeBlueprint(value) {
    const enteringManual = value === 'manual' && blueprintId !== 'manual'
    setBlueprintId(value)
    setCategoryOverrides(value === 'manual'
      ? {
          ...categoryOverrides,
          categories: enteringManual
            ? ['Category']
            : (categoryOverrides.categories?.length ? categoryOverrides.categories : ['Category']),
          Category: categoryOverrides.Category ?? {
            mandatoryStops: 0,
            maxStintMinutes: durationHours * 60,
            firstStintMaxMinutes: durationHours * 60,
          },
        }
      : categoryOverrides)
    setSaved(false)
  }

  function importTimingCategories() {
    const names = [...new Set(observedCategories.map(category => category.name).filter(Boolean))]
    if (names.length === 0) return
    setCategoryOverrides(current => {
      const next = { ...current, categories: names }
      for (const name of names) {
        next[name] = current[name] ?? {
          mandatoryStops: 0,
          maxStintMinutes: durationHours * 60,
          firstStintMaxMinutes: durationHours * 60,
        }
      }
      return next
    })
    setSaved(false)
  }

  async function persistRaceSetup(raceStart) {
    setSaving(true)
    setError('')
    setSaved(false)
    try {
      await onSave({
        durationHours,
        blueprintId,
        trackId: trackId || null,
        raceStartAt: raceStart,
        categoryOverrides,
      })
      setConfirmedRaceStartAt(raceStart)
      setSaved(true)
    } catch (e) {
      setError(e.message)
    } finally {
      setSaving(false)
    }
  }

  async function save(event) {
    event.preventDefault()
    await persistRaceSetup(confirmedRaceStartAt)
  }

  async function confirmRaceStart() {
    if (!raceStartAt) {
      setError('Set a race start time or use the live timing estimate before confirming.')
      return
    }
    const timestamp = new Date(raceStartAt)
    if (Number.isNaN(timestamp.getTime())) {
      setError('Enter a valid race start time.')
      return
    }
    await persistRaceSetup(timestamp.toISOString())
  }

  if (!setup) {
    return <div className={styles.empty}>Race setup is unavailable until a session starts.</div>
  }

  const durationOptions = [3, 4, 6, 7, 8, 12, 24]
  const tracks = setup.tracks ?? []
  const categories = blueprintId === 'manual'
    ? (categoryOverrides.categories?.length ? categoryOverrides.categories : ['Category'])
    : ['PRO', 'GOLD', 'SILVER']
  const globalRules = categoryOverrides.rules ?? {}
  const blueprint = setup.blueprint ?? {}
  const closedPit = blueprint.closedPit ?? {}
  const directionChange = closedPit.directionChange ?? {}

  return (
    <form className={styles.wrap} onSubmit={save}>
      <div className={styles.header}>
        <div>
          <small>{blueprintId === 'manual' ? 'Manual race rules' : 'KEB 2025 blueprint'}</small>
          <h2>Race setup</h2>
        </div>
        {blueprintId === 'keb-2025' && (
          <a
            className={styles.ruleVersion}
            href="https://docs.google.com/document/d/1kciMy0KYNTXv14EnyTMGL0Z7BLsp-JZc8kDVlkvAK78/edit?tab=t.0#heading=h.8j41yiue3vox"
            target="_blank"
            rel="noreferrer"
          >
            2025 regulation · Version 3 ↗
          </a>
        )}
        <button type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save setup'}</button>
      </div>

      <div className={styles.basicGrid}>
        <label>
          <span>Rule profile</span>
          <select value={blueprintId} onChange={event => changeBlueprint(event.target.value)}>
            <option value="keb-2025">KEB 2025</option>
            <option value="manual">Manual rules</option>
          </select>
        </label>
        <label>
          <span>Race duration</span>
          {blueprintId === 'manual'
            ? <input type="number" min="1" max="48" step="1" value={durationHours}
                onChange={event => { setDurationHours(Number(event.target.value)); setSaved(false) }} />
            : <select value={durationHours}
                onChange={event => { setDurationHours(Number(event.target.value)); setSaved(false) }}>
                {durationOptions.map(hours => <option key={hours} value={hours}>{hours} hours</option>)}
              </select>}
        </label>
        <label>
          <span>Track</span>
          <select value={trackId} onChange={event => { setTrackId(event.target.value); setSaved(false) }}>
            <option value="">Not selected</option>
            {tracks.map(track => <option key={track.id} value={track.id}>{track.name}</option>)}
          </select>
        </label>
        <label>
          <span>Race start time <small>device local time; confirm separately</small></span>
          <input type="datetime-local" value={raceStartAt}
            onChange={event => { setRaceStartAt(event.target.value); setSaved(false) }} />
        </label>
      </div>
      <div className={styles.startConfirm}>
        <div>
          <button type="button" disabled={!liveRaceStartEstimate || saving}
            onClick={() => { setRaceStartAt(toDateTimeInput(liveRaceStartEstimate)); setSaved(false) }}>
            Use live lap-1 estimate
          </button>
          <button type="button" disabled={saving || !raceStartAt} onClick={confirmRaceStart}>
            {saving ? 'Saving…' : confirmedRaceStartAt ? 'Confirm race start' : 'Start race'}
          </button>
        </div>
        <small>
          {confirmedRaceStartAt
            ? `Confirmed start: ${new Date(confirmedRaceStartAt).toLocaleString()}`
            : liveRaceStartEstimate
              ? 'Estimate is based on the live timing lap 1 timestamp minus its lap time.'
              : 'No live lap-1 estimate is available; enter the official start time manually.'}
        </small>
      </div>

      <div className={styles.categoryGrid}>
        {categories.map(category => {
          const values = categoryOverrides[category] ?? {}
          const changeDriverEveryStop = values.changeDriverEveryStop
            ?? (category === 'SILVER' && blueprintId === 'keb-2025')
          const maxConsecutive = values.maxConsecutiveStintsPerDriver
            ?? (changeDriverEveryStop ? 1 : 2)
          const observed = observedCategories.find(item => item.name === category)
          const colorLabel = blueprintId === 'keb-2025'
            ? ({ PRO: 'blue', GOLD: 'gold', SILVER: 'silver' }[category])
            : observed?.timingColor
          const colorClass = blueprintId === 'keb-2025' ? styles[`color${category}`] : ''
          return (
            <section key={category} className={styles.category}>
              <h3>{category}{colorLabel && <small className={colorClass}> · {colorLabel}</small>}</h3>
              <label>
                <span>Mandatory pit stops</span>
                <input type="number" min="0" value={values.mandatoryStops ?? 0}
                  onChange={event => updateCategory(category, 'mandatoryStops', event.target.value)} />
              </label>
              <label>
                <span>Maximum stint (min)</span>
                <input type="number" min="1" value={values.maxStintMinutes ?? 0}
                  onChange={event => updateCategory(category, 'maxStintMinutes', event.target.value)} />
              </label>
              <label>
                <span>First stint limit (min)</span>
                <input type="number" min="1" value={values.firstStintMaxMinutes ?? durationHours * 60}
                  onChange={event => updateCategory(category, 'firstStintMaxMinutes', event.target.value)} />
              </label>
              <label>
                <span>Maximum consecutive stints per driver</span>
                <input type="number" min="1" value={maxConsecutive}
                  disabled={changeDriverEveryStop}
                  onChange={event => updateCategory(category, 'maxConsecutiveStintsPerDriver', event.target.value)} />
              </label>
              <label className={styles.checkbox}>
                <input type="checkbox" checked={!!changeDriverEveryStop}
                  onChange={event => updateCategory(category, 'changeDriverEveryStop', event.target.checked)} />
                <span>Require a driver change at every stop</span>
              </label>
              <label className={styles.checkbox}>
                <input type="checkbox" checked={values.changeKartEveryStop !== false}
                  onChange={event => updateCategory(category, 'changeKartEveryStop', event.target.checked)} />
                <span>Require a kart change at every stop</span>
              </label>
            </section>
          )
        })}
      </div>
      {blueprintId === 'manual' && (
        <div className={styles.discoveredCategories}>
          <div>
            <strong>Live timing categories</strong>
            <small>
              {observedCategories.length > 0
                ? `${observedCategories.length} categories detected from recent competitor laps.`
                : 'Category data is not available yet.'}
            </small>
          </div>
          <button type="button" disabled={observedCategories.length === 0}
            onClick={importTimingCategories}>
            Use detected categories
          </button>
        </div>
      )}

      <section className={styles.category}>
        <h3>Race-wide rules</h3>
        <div className={styles.ruleGrid}>
          <RuleField label="Minimum drivers" value={globalRules.minDrivers ?? blueprint.drivers?.min ?? 1} min="1" max="9" onChange={value => updateRule('minDrivers', value)} />
          <RuleField label="Maximum drivers" value={globalRules.maxDrivers ?? blueprint.drivers?.max ?? 9} min="1" max="9" onChange={value => updateRule('maxDrivers', value)} />
          <RuleField label="Minimum driver time override (min; 0 = profile default)" value={globalRules.minDriverMinutes ?? 0} min="0" onChange={value => updateRule('minDriverMinutes', value)} />
          <RuleField label="Maximum driver time override (min; 0 = profile default)" value={globalRules.maxDriverMinutes ?? 0} min="0" onChange={value => updateRule('maxDriverMinutes', value)} />
          <RuleField label="Official minimum stint (min)" value={globalRules.officialMinStintMinutes ?? blueprint.stintMinutes?.min ?? 0} min="0" onChange={value => updateRule('officialMinStintMinutes', value)} />
          <RuleField label="Pit closure at race start (min)" value={globalRules.pitClosureFirstMinutes ?? closedPit.closedFirstMinutes ?? 0} min="0" onChange={value => updateRule('pitClosureFirstMinutes', value)} />
          <RuleField label="Pit closure at race finish (min)" value={globalRules.pitClosureLastMinutes ?? closedPit.closedLastMinutes ?? 0} min="0" onChange={value => updateRule('pitClosureLastMinutes', value)} />
          <RuleField label="Minimum pit time (seconds)" value={globalRules.minimumPitTimeSeconds ?? tracks.find(track => track.id === trackId)?.minPitSeconds ?? 135} min="0" onChange={value => updateRule('minimumPitTimeSeconds', value)} />
          <RuleField label="Dry lap reference (seconds)" value={globalRules.dryLapSeconds ?? 53.5} min="1" onChange={value => updateRule('dryLapSeconds', value)} />
          <RuleField label="Wet lap reference (seconds)" value={globalRules.wetLapSeconds ?? 90} min="1" onChange={value => updateRule('wetLapSeconds', value)} />
          <RuleField label="Direction-change closure before midpoint (min)" value={globalRules.directionBufferBeforeMinutes ?? directionChange.closedMinutesBeforeMiddle ?? 0} min="0" onChange={value => updateRule('directionBufferBeforeMinutes', value)} />
          <RuleField label="Direction-change closure after restart (min)" value={globalRules.directionBufferAfterMinutes ?? directionChange.closedMinutesAfterRestart ?? 0} min="0" onChange={value => updateRule('directionBufferAfterMinutes', value)} />
        </div>
      </section>

      {error && <div className={styles.error}>{error}</div>}
      {saved && <div className={styles.success}>Race setup saved.</div>}
    </form>
  )
}

function RuleField({ label, value, min, max, onChange }) {
  return (
    <label>
      <span>{label}</span>
      <input type="number" min={min} max={max} step="1" value={value}
        onChange={event => onChange(event.target.value)} />
    </label>
  )
}

function toDateTimeInput(value) {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
}
