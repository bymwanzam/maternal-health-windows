import React, { useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useData } from '../../DataContext.jsx'
import { useAuth } from '../../AuthContext.jsx'
import { COLUMNS, downloadTemplate, parseExcelFile } from '../../lib/excel.js'
import { enrichPatient } from '../../lib/assess.js'
import { RiskBadge } from '../../components/ui.jsx'

const FIELD_LABEL = Object.fromEntries(COLUMNS.map(c => [c.field, c.header]))

export default function ExcelImport() {
  const { importPatients, notify, settings } = useData()
  const { canDelete } = useAuth()
  const navigate = useNavigate()
  const inputRef = useRef(null)
  const [over, setOver] = useState(false)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState(null)
  const [error, setError] = useState(null)
  const [mode, setMode] = useState('merge')

  async function handleFile(file) {
    if (!file) return
    setError(null); setResult(null); setBusy(true)
    try {
      if (file.size > 25 * 1024 * 1024) throw new Error('File is larger than 25 MB.')
      const parsed = await parseExcelFile(file)
      setResult({ ...parsed, fileName: file.name })
    } catch (err) {
      setError(err.message || 'Could not read this file.')
    } finally {
      setBusy(false)
      if (inputRef.current) inputRef.current.value = ''
    }
  }

  const preview = useMemo(
    () => (result ? result.patients.map(p => enrichPatient(p, settings)) : []),
    [result, settings]
  )
  const errorsList = result?.problems.filter(p => p.level === 'error') ?? []
  const warnings = result?.problems.filter(p => p.level === 'warning') ?? []
  const levels = preview.reduce((acc, p) => { acc[p.assessment.level]++; return acc }, { high: 0, moderate: 0, normal: 0 })

  function confirmImport() {
    const summary = importPatients(result.patients, { mode, source: 'excel' })
    notify(`Imported ${summary.visits} visits: ${summary.added} new women, ${summary.updated} updated.`)
    navigate('/dashboard')
  }

  return (
    <div className="stack">
      <div className="card">
        <div className="card-head">
          <div><h2>Upload an Excel or CSV file</h2><p>One row per ANC visit. Repeat the woman's details (or Patient ID) on each of her rows.</p></div>
          <button className="btn" type="button" onClick={downloadTemplate}>⬇ Download template</button>
        </div>
        <div
          className={`drop ${over ? 'over' : ''}`}
          role="button"
          tabIndex={0}
          onClick={() => inputRef.current?.click()}
          onKeyDown={e => (e.key === 'Enter' || e.key === ' ') && inputRef.current?.click()}
          onDragOver={e => { e.preventDefault(); setOver(true) }}
          onDragLeave={() => setOver(false)}
          onDrop={e => { e.preventDefault(); setOver(false); handleFile(e.dataTransfer.files?.[0]) }}
        >
          <div className="big" aria-hidden>{busy ? '⏳' : '📥'}</div>
          <b>{busy ? 'Reading file…' : 'Drop a file here or click to choose'}</b>
          <p className="faint">.xlsx, .xls or .csv · column names like "Hb", "BP", "GA", "Village" are recognised automatically</p>
          <input ref={inputRef} type="file" accept=".xlsx,.xls,.csv" hidden onChange={e => handleFile(e.target.files?.[0])} />
        </div>
        {error && <div className="alert error" style={{ marginTop: 12 }}>{error}</div>}
      </div>

      {result && (
        <div className="card">
          <div className="card-head">
            <div>
              <h2>Preview: {result.fileName}</h2>
              <p>Sheet "{result.sheetName}" · {preview.length} women · {result.visitCount} visits · {result.skipped} rows skipped</p>
            </div>
            <div className="actions">
              <span className="badge" style={{ background: 'var(--high-soft)', color: '#8f1d1d' }}>{levels.high} high</span>
              <span className="badge" style={{ background: 'var(--moderate-soft)', color: '#7a4304' }}>{levels.moderate} moderate</span>
              <span className="badge" style={{ background: 'var(--normal-soft)', color: '#14532d' }}>{levels.normal} normal</span>
            </div>
          </div>

          <p className="faint" style={{ marginBottom: 10 }}>
            Columns recognised: {result.mapping.filter(Boolean).map(f => FIELD_LABEL[f]).join(', ')}
            {result.unknown.length > 0 && <> · <b>ignored:</b> {result.unknown.join(', ')}</>}
          </p>

          {errorsList.length > 0 && (
            <div className="alert error" style={{ marginBottom: 10 }}>
              <b>{errorsList.length} row{errorsList.length > 1 ? 's' : ''} could not be imported</b>
              <ul>{errorsList.slice(0, 8).map((p, i) => <li key={i}>Row {p.rowNumber}: {p.message}</li>)}</ul>
              {errorsList.length > 8 && <p>…and {errorsList.length - 8} more.</p>}
            </div>
          )}
          {warnings.length > 0 && (
            <details className="alert warn" style={{ marginBottom: 10 }}>
              <summary><b>{warnings.length} warning{warnings.length > 1 ? 's' : ''}</b> — some values were out of range and ignored</summary>
              <ul>{warnings.slice(0, 30).map((p, i) => <li key={i}>Row {p.rowNumber}: {p.message}</li>)}</ul>
            </details>
          )}

          {preview.length > 0 && (
            <>
              <div className="table-wrap" style={{ maxHeight: 360, overflowY: 'auto' }}>
                <table>
                  <thead><tr><th>Name</th><th className="num">Age</th><th>Facility</th><th className="num">Visits</th><th>Latest BP</th><th className="num">Latest Hb</th><th>Risk</th></tr></thead>
                  <tbody>
                    {preview.slice(0, 200).map((p, i) => {
                      const v = p.visits[p.visits.length - 1]
                      return (
                        <tr key={i}>
                          <td>{p.name}{p.externalId && <div className="faint">{p.externalId}</div>}</td>
                          <td className="num">{p.age}</td>
                          <td>{p.facility || '—'}</td>
                          <td className="num">{p.totalVisits}</td>
                          <td>{v?.bpSystolic ? `${v.bpSystolic}/${v.bpDiastolic}` : '—'}</td>
                          <td className="num">{v?.haemoglobin ?? '—'}</td>
                          <td><RiskBadge level={p.assessment.level} score={p.assessment.score} /></td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
              {preview.length > 200 && <p className="faint" style={{ marginTop: 6 }}>Showing the first 200 of {preview.length}.</p>}

              <div className="form-foot" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
                <div className="checks" role="radiogroup" aria-label="Import mode">
                  <label className="check"><input type="radio" name="mode" checked={mode === 'merge'} onChange={() => setMode('merge')} /> Merge with existing records</label>
                  {canDelete && (
                    <label className="check"><input type="radio" name="mode" checked={mode === 'replace'} onChange={() => setMode('replace')} /> Replace previous Excel imports</label>
                  )}
                </div>
                <div className="actions">
                  <button className="btn" type="button" onClick={() => setResult(null)}>Cancel</button>
                  <button className="btn primary" type="button" onClick={confirmImport}>Import {preview.length} women</button>
                </div>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  )
}
