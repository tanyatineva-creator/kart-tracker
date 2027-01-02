import { useEffect, useState } from 'react'
import styles from './RaceSetup.module.css'

export function RaceSetup({
  setup,
  onSave,
  liveRaceStartEstimate = null,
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
    setCategoryOverrides(current => ({
      ...current,
      [category]: {
        ...current[category],
        [field]: Number(value),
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
    setBlueprintId(value)
    setCategoryOverrides(value === 'manual'
      ? {
          ...categoryOverrides,
          Category: categoryOverrides.Category ?? {
            mandatoryStops: 0,
            maxStintMinutes: durationHours * 60,
            firstStintMaxMinutes: durationHours * 60,
          },
        }
      : categoryOverrides)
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
  const categories = blueprintId === 'manual' ? ['Category'] : ['PRO', 'GOLD', 'SILVER']
  const globalRules = categoryOverrides.rules ?? {}

  return (
    <form className={styles.wrap} onSubmit={save}>
      <div className={styles.header}>
        <div>
          <small>{blueprintId === 'manual' ? 'Manual race rules' : 'KEB 2025 blueprint'}</small>
          <h2>Race setup</h2>
        </div>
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
                onChange={event => setDurationHours(Number(event.target.value))} />
            : <select value={durationHours} onChange={event => setDurationHours(Number(event.target.value))}>
                {durationOptions.map(hours => <option key={hours} value={hours}>{hours} hours</option>)}
              </select>}
        </label>
        <label>
          <span>Track</span>
          <select value={trackId} onChange={event => setTrackId(event.target.value)}>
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
            onClick={() => setRaceStartAt(toDateTimeInput(liveRaceStartEstimate))}>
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
          return (
            <section key={category} className={styles.category}>
              <h3>{category}</h3>
              <label>
                <span>Mandatory pit stops</span>
                <input type="number" min="0" value={values.mandatoryStops ?? 0}
                  onChange={event => updateCategory(category, 'mandatoryStops', event.target.value)} />
              </label>
              <label>
                <span>Maximum stint (min)</span>
                <input type="number" min="0" value={values.maxStintMinutes ?? 0}
                  onChange={event => updateCategory(category, 'maxStintMinutes', event.target.value)} />
              </label>
              <label>
                <span>First stint limit (min)</span>
                <input type="number" min="1" value={values.firstStintMaxMinutes ?? durationHours * 60}
                  onChange={event => updateCategory(category, 'firstStintMaxMinutes', event.target.value)} />
              </label>
            </section>
          )
        })}
      </div>

      <section className={styles.category}>
        <h3>Race-wide rules</h3>
        <div className={styles.ruleGrid}>
          <RuleField label="Minimum drivers" value={globalRules.minDrivers ?? 1} min="1" max="9" onChange={value => updateRule('minDrivers', value)} />
          <RuleField label="Maximum drivers" value={globalRules.maxDrivers ?? 9} min="1" max="9" onChange={value => updateRule('maxDrivers', value)} />
          <RuleField label="Minimum driver time override (min; 0 = profile default)" value={globalRules.minDriverMinutes ?? 0} min="0" onChange={value => updateRule('minDriverMinutes', value)} />
          <RuleField label="Maximum driver time override (min; 0 = profile default)" value={globalRules.maxDriverMinutes ?? 0} min="0" onChange={value => updateRule('maxDriverMinutes', value)} />
          <RuleField label="Maximum consecutive stints per driver" value={globalRules.maxConsecutiveStintsPerDriver ?? 2} min="1" onChange={value => updateRule('maxConsecutiveStintsPerDriver', value)} />
          <RuleField label="Official minimum stint (min)" value={globalRules.officialMinStintMinutes ?? 0} min="0" onChange={value => updateRule('officialMinStintMinutes', value)} />
          <RuleField label="Pit closure at race start (min)" value={globalRules.pitClosureFirstMinutes ?? 0} min="0" onChange={value => updateRule('pitClosureFirstMinutes', value)} />
          <RuleField label="Pit closure at race finish (min)" value={globalRules.pitClosureLastMinutes ?? 0} min="0" onChange={value => updateRule('pitClosureLastMinutes', value)} />
          <RuleField label="Minimum pit time (seconds)" value={globalRules.minimumPitTimeSeconds ?? tracks.find(track => track.id === trackId)?.minPitSeconds ?? 135} min="0" onChange={value => updateRule('minimumPitTimeSeconds', value)} />
          <RuleField label="Dry lap reference (seconds)" value={globalRules.dryLapSeconds ?? 53.5} min="1" onChange={value => updateRule('dryLapSeconds', value)} />
          <RuleField label="Wet lap reference (seconds)" value={globalRules.wetLapSeconds ?? 90} min="1" onChange={value => updateRule('wetLapSeconds', value)} />
          <RuleField label="Direction-change buffer (min)" value={globalRules.directionBufferMinutes ?? 0} min="0" onChange={value => updateRule('directionBufferMinutes', value)} />
          <label className={styles.checkbox}>
            <input type="checkbox" checked={globalRules.changeKartEveryStop !== false}
              onChange={event => updateRule('changeKartEveryStop', event.target.checked)} />
            <span>Require a kart change at every stop</span>
          </label>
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
