import React from 'react'
import { Navigate, useNavigate, useParams } from 'react-router-dom'
import { PageHead } from '../components/ui.jsx'
import ManualEntry from './add/ManualEntry.jsx'
import ExcelImport from './add/ExcelImport.jsx'

const MODES = {
  manual: { icon: '✍️', title: 'Manual entry', text: 'Register a woman and record her first ANC visit.', Component: ManualEntry },
  excel: { icon: '📄', title: 'Excel upload', text: 'Import many women and visits from .xlsx or .csv.', Component: ExcelImport },
}

export default function AddData() {
  const { mode } = useParams()
  const navigate = useNavigate()
  const current = MODES[mode]
  if (!current) return <Navigate to="/add/manual" replace />
  const { Component } = current

  return (
    <>
      <PageHead title="Add data" icon="plus" sub="Every source feeds the same risk engine, dashboard and alerts." />
      <div className="choices" role="tablist" aria-label="Data source">
        {Object.entries(MODES).map(([k, m]) => (
          <button key={k} type="button" role="tab" aria-selected={k === mode} className={`choice ${k === mode ? 'on' : ''}`} onClick={() => navigate(`/add/${k}`)}>
            <span className="ico" aria-hidden>{m.icon}</span>
            <span><b>{m.title}</b><span>{m.text}</span></span>
          </button>
        ))}
      </div>
      <Component />
    </>
  )
}
