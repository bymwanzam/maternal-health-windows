// src/charts/RiskDistributionChart.jsx
import React from 'react'
import { PieChart, Pie, Cell, Tooltip, ResponsiveContainer } from 'recharts'

const DEFAULT_DATA = [
  { name: 'High risk', value: 0, color: '#dc2626' },
  { name: 'Moderate',  value: 0, color: '#d97706' },
  { name: 'Normal',    value: 0, color: '#16a34a' },
]

export default function RiskDistributionChart({ data = DEFAULT_DATA, total = 0, height = 220 }) {
  return (
    <div>
      <div className="donut-wrap" style={{ height }}>
      <ResponsiveContainer width="100%" height={height}>
        <PieChart>
          <Pie
            data={data}
            cx="50%"
            cy="50%"
            outerRadius={height / 2 - 20}
            innerRadius={height / 4}
            dataKey="value"
            paddingAngle={data.filter(d => d.value > 0).length > 1 ? 2 : 0}
            cornerRadius={4}
            strokeWidth={0}
            stroke="#fff"
          >
            {data.map((entry, i) => <Cell key={i} fill={entry.color} />)}
          </Pie>
          <Tooltip
            contentStyle={{ borderRadius: 8, border: '1px solid #e2e8f0', fontSize: 12 }}
            formatter={(value, name) => [value, name]}
          />
        </PieChart>
      </ResponsiveContainer>
        {/* Total in the middle of the ring; the legend below gives each share */}
        <div className="donut-center" aria-hidden>
          <b>{total}</b>
          <span>{total === 1 ? 'woman' : 'women'}</span>
        </div>
      </div>

      {/* Legend */}
      <div>
        {data.map(entry => {
          const pct = total > 0 ? Math.round((entry.value / total) * 100) : 0
          return (
            <div
              key={entry.name}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                padding: '6px 0',
                borderBottom: '1px solid #f1f5f9',
              }}
            >
              <span style={{ width: 10, height: 10, borderRadius: '50%', background: entry.color, display: 'inline-block' }} />
              <span style={{ flex: 1, color: '#64748b', fontSize: 12 }}>{entry.name}</span>
              <span style={{ fontWeight: 700, color: entry.color, fontSize: 12 }}>{entry.value}</span>
              <span style={{ color: '#94a3b8', fontSize: 11, minWidth: 30, textAlign: 'right' }}>{pct}%</span>
            </div>
          )
        })}
      </div>
    </div>
  )
}