// The link from the High Risk Pregnancy tool back to the Maternal Death Recommendation tool: when a
// facility that had a maternal death sees a woman with the same risk factor, the recommendation the
// review made is shown again, with its agreed actions, timeline and status, and a link to the review.
import React from 'react'
import { Link } from 'react-router-dom'
import { useDeaths } from '../DeathsContext.jsx'
import { fmtDate } from './ui.jsx'
import { Icon } from './art.jsx'
import { STATUS_LABELS, deathRef, lessonsFor, patientTags, tagLabel } from '../lib/deathsEngine.js'
import { isEnabled } from '../lib/modules.js'

export function RecStatus({ state }) {
  return <span className={`md-status ${state}`}><span className="dot" />{STATUS_LABELS[state] || state}</span>
}

/**
 * patient: an ANC record enriched by assess.js (or a draft enriched the same way).
 * compact: one line per recommendation, for the data-entry forms.
 */
export default function DeathLessons({ patient, compact = false }) {
  const { deaths } = useDeaths()
  const lessons = isEnabled('deaths') ? lessonsFor(patient, patientTags(patient), deaths) : []
  if (!lessons.length) return null
  const open = lessons.filter(l => l.state !== 'done')
  const factors = [...new Set(lessons.flatMap(l => l.matched))]
  const deathsCount = new Set(lessons.map(l => l.death.id)).size

  return (
    <section className={`md-lessons ${open.length ? 'open' : 'closed'} ${compact ? 'compact' : ''}`} aria-live="polite">
      <div className="md-lessons-head">
        <span className="md-lessons-ico" aria-hidden><Icon name="clipboard" size={18} /></span>
        <div>
          <b>Reminder: {deathsCount === 1 ? 'a maternal death' : `${deathsCount} maternal deaths`} at {patient.facility} {deathsCount === 1 ? 'was' : 'were'} linked to {factors.map(tagLabel).join(' / ')}</b>
          <span>This woman has the same risk factor. Apply what the review recommended{open.length ? `: ${open.length} recommendation${open.length === 1 ? ' is' : 's are'} still open` : ''}.</span>
        </div>
      </div>
      <ul>
        {lessons.slice(0, compact ? 3 : 6).map(({ death, rec, matched, state }) => (
          <li key={rec.id}>
            <div className="md-lesson-top">
              <RecStatus state={state} />
              <span className="faint">{matched.map(tagLabel).join(', ')} · death of {fmtDate(death.dateOfDeath)} · due {fmtDate(rec.dueDate)}</span>
            </div>
            <b className="md-lesson-text">{rec.text}</b>
            {!compact && rec.actions && (
              <ul className="md-actions">{rec.actions.split('\n').map(s => s.trim()).filter(Boolean).map((a, i) => <li key={i}>{a}</li>)}</ul>
            )}
            <Link to={`/deaths/${death.id}#${rec.id}`} className="md-lesson-link">Open the review ({deathRef(death)}) <Icon name="logout" size={13} /></Link>
          </li>
        ))}
      </ul>
      {lessons.length > (compact ? 3 : 6) && <p className="faint">and {lessons.length - (compact ? 3 : 6)} more in the Maternal Death Recommendation tool.</p>}
    </section>
  )
}
