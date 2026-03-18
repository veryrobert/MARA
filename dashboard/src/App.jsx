import { useState, useMemo } from 'react'
import {
  ComposedChart, BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer,
  PieChart, Pie, Cell, LineChart, Line, CartesianGrid, LabelList,
} from 'recharts'
import data from './data.json'
import './App.css'

// ── constants ─────────────────────────────────────────────────────────────────

const SCHED7 = {
  '1':  'Dredging',
  '2':  'Scientific Research',
  '3':  'Site Investigation',
  '4':  'Aquaculture',
  '5':  'Recreation / Tourism',
  '6':  'Deposition / Disposal',
  '7':  'Salvage / Wreck',
  '8':  'Renewable Energy',
  '9':  'Infrastructure',
  '10': 'Seaweed Harvesting',
  '13': 'Submarine Cable',
}

const STATUS_COLORS = {
  'Applied':              '#3182ce',
  'Determined':           '#38a169',
  'Withdrawn':            '#e53e3e',
  'Consultation Open':    '#319795',
  'Consultation Closed':  '#dd6b20',
  'Returned':             '#c05621',
  'Surrendered':          '#805ad5',
}

const CAT_COLORS = { 'MUL': '#4299e1', 'MAC': '#48bb78', 'mul': '#4299e1', 'mac': '#48bb78' }

function rfiColor(rate) {
  if (rate >= 75) return '#fc8181'
  if (rate >= 50) return '#f6ad55'
  if (rate >= 25) return '#f6e05e'
  return '#68d391'
}

const BADGE_CLASS = {
  'Applied':              'badge-applied',
  'Determined':           'badge-determined',
  'Withdrawn':            'badge-withdrawn',
  'Returned':             'badge-returned',
  'Surrendered':          'badge-surrendered',
  'Consultation Open':    'badge-consultation-open',
  'Consultation Closed':  'badge-consultation-closed',
}

// ── helpers ──────────────────────────────────────────────────────────────────

function parseDate(str) {
  if (!str || str === '-') return null
  const [d, m, y] = str.split('/')
  return new Date(+y, +m - 1, +d)
}

function daysBetween(a, b) {
  if (!a || !b) return null
  return Math.round((b - a) / (1000 * 60 * 60 * 24))
}

// ── normalise records ─────────────────────────────────────────────────────────

const allRecords = data.map(r => {
  const receivedDate   = parseDate(r['Received'])
  const determinedDate = parseDate(r['Determined Date'])
  const processingDays = r.Status === 'Determined' ? daysBetween(receivedDate, determinedDate) : null
  const schedList      = r['Schedule 7'] ? r['Schedule 7'].split(',').map(s => s.trim()).filter(Boolean) : []
  const primarySched   = schedList[0] || null
  return {
    ...r,
    category:                r.Categories?.replace(/["\[\]]/g, '') || '',
    receivedDate,
    determinedDate,
    processingDays,
    schedList,
    primarySched,
    activityType:            primarySched ? (SCHED7[primarySched] || `Schedule ${primarySched}`) : 'Unclassified',
    rfi_issued:              r.rfi_issued === 'True' || r.rfi_issued === true,
    rfi_count:               parseInt(r.rfi_count, 10) || 0,
    had_public_consultation: r.had_public_consultation === 'True' || r.had_public_consultation === true,
  }
})

// ── chart data builders ───────────────────────────────────────────────────────

function buildTimeline(records) {
  const map = {}
  records.forEach(r => {
    if (!r.receivedDate) return
    const key = `${r.receivedDate.getFullYear()}-${String(r.receivedDate.getMonth() + 1).padStart(2, '0')}`
    map[key] = (map[key] || 0) + 1
  })
  const entries = Object.entries(map).sort()
  // Add 3-month rolling average
  return entries.map(([month, count], i, arr) => {
    const window = arr.slice(Math.max(0, i - 2), i + 1).map(e => e[1])
    const rolling = Math.round((window.reduce((a, b) => a + b, 0) / window.length) * 10) / 10
    return { month, count, rolling }
  })
}

function calcRates(records) {
  const dates = records.map(r => r.receivedDate).filter(Boolean).sort((a, b) => a - b)
  if (dates.length < 2) return { perWeek: 0, perMonth: 0 }
  const spanDays = (dates[dates.length - 1] - dates[0]) / (1000 * 60 * 60 * 24)
  return {
    perWeek:  Math.round((dates.length / (spanDays / 7)) * 10) / 10,
    perMonth: Math.round((dates.length / (spanDays / 30.4)) * 10) / 10,
  }
}

function buildCountyData(records) {
  const map = {}
  records.forEach(r => {
    const counties = r.County ? r.County.split(',').map(c => c.trim()).filter(Boolean) : ['Unknown']
    counties.forEach(c => { map[c] = (map[c] || 0) + 1 })
  })
  return Object.entries(map).sort((a, b) => b[1] - a[1]).map(([name, value]) => ({ name, value }))
}

function buildStatusData(records) {
  const map = {}
  records.forEach(r => { map[r.Status] = (map[r.Status] || 0) + 1 })
  return Object.entries(map).sort((a, b) => b[1] - a[1]).map(([name, value]) => ({ name, value }))
}

function buildCategoryData(records) {
  const map = {}
  records.forEach(r => { const c = r.category.toUpperCase(); map[c] = (map[c] || 0) + 1 })
  return Object.entries(map).map(([name, value]) => ({ name, value }))
}

function buildActivityRFIData(records) {
  const map = {}
  records.forEach(r => {
    const t = r.activityType
    if (!map[t]) map[t] = { total: 0, rfi: 0 }
    map[t].total += 1
    if (r.rfi_issued) map[t].rfi += 1
  })
  return Object.entries(map)
    .map(([name, d]) => ({
      name,
      total:   d.total,
      rfiRate: d.total ? Math.round((d.rfi / d.total) * 100) : 0,
      rfiCount: d.rfi,
    }))
    .filter(d => d.total >= 2)
    .sort((a, b) => b.rfiRate - a.rfiRate)
}

const TIME_BUCKETS = [
  { label: '0–2m',   min: 0,   max: 60 },
  { label: '2–4m',   min: 61,  max: 120 },
  { label: '4–6m',   min: 121, max: 180 },
  { label: '6–9m',   min: 181, max: 270 },
  { label: '9–12m',  min: 271, max: 365 },
  { label: '1–1.5y', min: 366, max: 548 },
  { label: '1.5y+',  min: 549, max: Infinity },
]

function buildProcessingHistogram(records) {
  return TIME_BUCKETS.map(b => ({
    label:         b.label,
    'With RFI':    records.filter(r => r.processingDays != null && r.rfi_issued  && r.processingDays >= b.min && r.processingDays <= b.max).length,
    'Without RFI': records.filter(r => r.processingDays != null && !r.rfi_issued && r.processingDays >= b.min && r.processingDays <= b.max).length,
  }))
}

function buildCategoryHistogram(records) {
  return TIME_BUCKETS.map(b => ({
    label: b.label,
    'MUL': records.filter(r => r.processingDays != null && r.category === 'mul' && r.processingDays >= b.min && r.processingDays <= b.max).length,
    'MAC': records.filter(r => r.processingDays != null && r.category === 'mac' && r.processingDays >= b.min && r.processingDays <= b.max).length,
  }))
}

function calcStats(arr) {
  if (!arr.length) return null
  const sorted = [...arr].sort((a, b) => a - b)
  return {
    avg:    Math.round(arr.reduce((s, v) => s + v, 0) / arr.length),
    median: sorted[Math.floor(sorted.length / 2)],
    min:    sorted[0],
    max:    sorted[sorted.length - 1],
    n:      arr.length,
  }
}

// ── shared tooltip ────────────────────────────────────────────────────────────

const SimpleTooltip = ({ active, payload, label }) => {
  if (!active || !payload?.length) return null
  return (
    <div className="chart-tooltip">
      {label && <div className="tooltip-label">{label}</div>}
      {payload.map(p => (
        <div key={p.name} style={{ color: p.fill || p.stroke || '#ffffff' }}>
          {p.name}: <strong>{p.value}{p.unit || ''}</strong>
        </div>
      ))}
    </div>
  )
}

// ── chart cards ───────────────────────────────────────────────────────────────

function StatusBreakdown({ records }) {
  const chartData = useMemo(() => buildStatusData(records), [records])
  const total = records.length
  return (
    <div className="chart-card">
      <div className="chart-title">Status Breakdown</div>
      <ResponsiveContainer width="100%" height={200}>
        <BarChart data={chartData} layout="vertical" margin={{ left: 4, right: 40, top: 4, bottom: 4 }} barSize={14}>
          <XAxis type="number" hide />
          <YAxis type="category" dataKey="name" tick={{ fontSize: 11, fill: '#999' }} width={140} axisLine={false} tickLine={false} />
          <Tooltip content={<SimpleTooltip />} cursor={{ fill: 'transparent' }} />
          <Bar dataKey="value" name="Applications" radius={[0, 3, 3, 0]}>
            {chartData.map((entry, i) => (
              <Cell key={i} fill={STATUS_COLORS[entry.name] || '#94a3b8'} />
            ))}
            <LabelList dataKey="value" position="right" style={{ fontSize: 11, fill: '#555' }} />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}

function TypeBreakdown({ records }) {
  const chartData = useMemo(() => buildCategoryData(records), [records])
  return (
    <div className="chart-card">
      <div className="chart-title">Application Type</div>
      <ResponsiveContainer width="100%" height={200}>
        <BarChart data={chartData} barSize={64} margin={{ top: 28, bottom: 4, left: 4, right: 4 }}>
          <XAxis dataKey="name" tick={{ fontSize: 13, fill: '#999' }} axisLine={false} tickLine={false} />
          <YAxis hide />
          <Tooltip content={<SimpleTooltip />} cursor={{ fill: 'transparent' }} />
          <Bar dataKey="value" name="Applications" radius={[4, 4, 0, 0]}>
            {chartData.map((entry, i) => (
              <Cell key={i} fill={CAT_COLORS[entry.name] || '#94a3b8'} />
            ))}
            <LabelList dataKey="value" position="top" style={{ fontSize: 13, fill: '#555' }} />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}

function CountyChart({ records }) {
  const chartData = useMemo(() => buildCountyData(records), [records])
  const maxVal = Math.max(...chartData.map(d => d.value))
  return (
    <div className="chart-card">
      <div className="chart-title">Applications by County</div>
      <ResponsiveContainer width="100%" height={Math.min(500, Math.max(200, chartData.length * 22))}>
        <BarChart data={chartData} layout="vertical" margin={{ left: 4, right: 36, top: 4, bottom: 4 }} barSize={12}>
          <XAxis type="number" hide />
          <YAxis type="category" dataKey="name" tick={{ fontSize: 11, fill: '#999' }} width={75} axisLine={false} tickLine={false} />
          <Tooltip content={<SimpleTooltip />} cursor={{ fill: 'transparent' }} />
          <Bar dataKey="value" name="Applications" fill="#4299e1" radius={[0, 3, 3, 0]}>
            <LabelList dataKey="value" position="right" style={{ fontSize: 11, fill: '#555' }} />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}

function ActivityRFIChart({ records }) {
  const chartData = useMemo(() => buildActivityRFIData(records), [records])
  return (
    <div className="chart-card wide">
      <div className="chart-title">RFI Rate by Activity Type (Schedule 7)</div>
      <ResponsiveContainer width="100%" height={220}>
        <BarChart data={chartData} layout="vertical" margin={{ left: 4, right: 56, top: 4, bottom: 4 }} barSize={14}>
          <XAxis type="number" hide />
          <YAxis type="category" dataKey="name" tick={{ fontSize: 11, fill: '#999' }} width={150} axisLine={false} tickLine={false} />
          <Tooltip
            cursor={{ fill: 'transparent' }}
            content={({ active, payload, label }) => {
              if (!active || !payload?.length) return null
              const d = payload[0]?.payload
              return (
                <div className="chart-tooltip">
                  <div className="tooltip-label">{label}</div>
                  <div>RFI rate: <strong>{d?.rfiRate}%</strong></div>
                  <div style={{ color: '#999', fontSize: 11 }}>{d?.rfiCount} of {d?.total} applications</div>
                </div>
              )
            }}
          />
          <Bar dataKey="rfiRate" name="RFI Rate %" radius={[0, 3, 3, 0]}>
            {chartData.map((entry, i) => (
              <Cell key={i} fill={rfiColor(entry.rfiRate)} />
            ))}
            <LabelList dataKey="rfiRate" position="right" formatter={v => `${v}%`} style={{ fontSize: 11, fill: '#555' }} />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}

function ProcessingTimeChart({ records }) {
  const histData = useMemo(() => buildProcessingHistogram(records), [records])
  const determined = records.filter(r => r.processingDays != null)
  const withRFI    = determined.filter(r => r.rfi_issued)
  const withoutRFI = determined.filter(r => !r.rfi_issued)
  const avg    = n => n.length ? Math.round(n.reduce((s, r) => s + r.processingDays, 0) / n.length) : null

  const avgAll    = avg(determined)
  const avgRFI    = avg(withRFI)
  const avgNoRFI  = avg(withoutRFI)

  return (
    <div className="chart-card wide">
      <div className="chart-title">Processing Time — Determined Applications</div>
      <div className="avg-row">
        {[
          { label: 'Avg (all)',       value: avgAll   },
          { label: 'Avg with RFI',    value: avgRFI   },
          { label: 'Avg without RFI', value: avgNoRFI },
        ].filter(x => x.value != null).map(item => (
          <div key={item.label} className="avg-chip">
            <span className="avg-value">{item.value}d</span>
            <span className="avg-label">{item.label}</span>
            <span className="avg-months">({(item.value / 30.4).toFixed(1)} mo)</span>
          </div>
        ))}
      </div>
      <ResponsiveContainer width="100%" height={200}>
        <BarChart data={histData} margin={{ left: 4, right: 20, top: 4, bottom: 4 }} barGap={2}>
          <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#bbb' }} axisLine={false} tickLine={false} />
          <YAxis hide />
          <Tooltip content={<SimpleTooltip />} cursor={{ fill: 'transparent' }} />
          <Bar dataKey="With RFI"    fill="#f6ad55" radius={[3, 3, 0, 0]} />
          <Bar dataKey="Without RFI" fill="#63b3ed" radius={[3, 3, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
      <div className="chart-legend">
        <span className="legend-dot" style={{ background: '#f6ad55' }} /> With RFI &nbsp;
        <span className="legend-dot" style={{ background: '#63b3ed' }} /> Without RFI
      </div>
    </div>
  )
}

function Timeline({ records }) {
  const chartData = useMemo(() => buildTimeline(records), [records])
  const { perWeek, perMonth } = useMemo(() => calcRates(records), [records])
  return (
    <div className="chart-card wide">
      <div className="chart-title">Applications Received by Month</div>
      <div className="avg-row" style={{ marginBottom: 12 }}>
        <div className="avg-chip" style={{ borderColor: 'rgba(255,255,255,0.15)' }}>
          <span className="avg-value" style={{ color: '#111', fontSize: 16 }}>{perMonth}</span>
          <span className="avg-label">avg / month</span>
        </div>
        <div className="avg-chip" style={{ borderColor: 'rgba(255,255,255,0.15)' }}>
          <span className="avg-value" style={{ color: '#111', fontSize: 16 }}>{perWeek}</span>
          <span className="avg-label">avg / week</span>
        </div>
        <div style={{ fontSize: 12, color: '#bbb', alignSelf: 'center' }}>
          Peak: Oct 2025 (10) &nbsp;|&nbsp; 2024 busiest year (72 applications)
        </div>
      </div>
      <ResponsiveContainer width="100%" height={200}>
        <ComposedChart data={chartData} margin={{ left: 4, right: 20, top: 4, bottom: 4 }}>
          <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#aaa' }} interval={5} axisLine={false} tickLine={false} />
          <YAxis hide />
          <Tooltip content={<SimpleTooltip />} cursor={{ fill: 'transparent' }} />
          <Bar dataKey="count" name="Applications" fill="rgba(66,153,225,0.5)" radius={[2, 2, 0, 0]} barSize={12} />
          <Line type="monotone" dataKey="rolling" name="3-month avg" stroke="#f6ad55" strokeWidth={2} dot={false} />
        </ComposedChart>
      </ResponsiveContainer>
      <div className="chart-legend">
        <span className="legend-dot" style={{ background: 'rgba(66,153,225,0.5)' }} /> Monthly count &nbsp;
        <span className="legend-dot" style={{ background: '#f6ad55' }} /> 3-month rolling average
      </div>
    </div>
  )
}

function ConsultationChart({ records }) {
  const chartData = useMemo(() => {
    const consulted = records.filter(r => r.had_public_consultation)
    const byStatus = {}
    consulted.forEach(r => { byStatus[r.Status] = (byStatus[r.Status] || 0) + 1 })
    return Object.entries(byStatus)
      .sort((a, b) => b[1] - a[1])
      .map(([name, value]) => ({ name, value }))
  }, [records])

  const total       = records.length
  const consulted   = records.filter(r => r.had_public_consultation).length
  const notConsulted= total - consulted

  return (
    <div className="chart-card">
      <div className="chart-title">Public Consultation</div>
      <div className="consult-summary">
        <div className="consult-big">
          <span className="consult-num">{consulted}</span>
          <span className="consult-den"> / {total}</span>
        </div>
        <div className="consult-label">applications required a public consultation ({Math.round(consulted/total*100)}%)</div>
        <div className="consult-note">Note: status "Consultation Open/Closed" shows current stage only — {consulted - (records.filter(r => r.Status === 'Consultation Open' || r.Status === 'Consultation Closed').length)} additional determined applications also went through consultation.</div>
      </div>
      {chartData.length > 0 && (
        <ResponsiveContainer width="100%" height={140}>
          <BarChart data={chartData} layout="vertical" margin={{ left: 4, right: 36, top: 8, bottom: 4 }} barSize={12}>
            <XAxis type="number" hide />
            <YAxis type="category" dataKey="name" tick={{ fontSize: 11, fill: '#999' }} width={130} axisLine={false} tickLine={false} />
            <Tooltip content={<SimpleTooltip />} cursor={{ fill: 'transparent' }} />
            <Bar dataKey="value" name="Had consultation" radius={[0, 3, 3, 0]}>
              {chartData.map((entry, i) => (
                <Cell key={i} fill={STATUS_COLORS[entry.name] || '#4299e1'} />
              ))}
              <LabelList dataKey="value" position="right" style={{ fontSize: 11, fill: '#555' }} />
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      )}
    </div>
  )
}

function TopBottomPanel({ records, category, color, stats }) {
  const determined = records
    .filter(r => r.category === category && r.processingDays != null)
    .sort((a, b) => a.processingDays - b.processingDays)

  if (!determined.length) return null

  const shortest = determined.slice(0, 5)
  const longest  = determined.slice(-5).reverse()

  // Merge into single table: shortest first (green days), then a divider row, then longest (red days)
  return (
    <div className="timing-panel">
      <div className="timing-panel-header">
        <span className="timing-badge">{category.toUpperCase()}</span>
        <div className="timing-panel-stats">
          <div className="tp-stat"><span>{stats.avg}d</span><span>avg</span></div>
          <div className="tp-divider" />
          <div className="tp-stat"><span>{stats.median}d</span><span>median</span></div>
          <div className="tp-divider" />
          <div className="tp-stat"><span>{stats.min}–{stats.max}d</span><span>range</span></div>
          <div className="tp-divider" />
          <div className="tp-stat"><span>{stats.n}</span><span>determined</span></div>
        </div>
      </div>

      <table className="timing-panel-table">
        <thead>
          <tr><th>#</th><th>Ref</th><th>Applicant</th><th>Received</th><th>Determined</th><th>Days</th></tr>
        </thead>
        <tbody>
          <tr className="section-divider-row">
            <td colSpan={6} className="section-label green-text">5 Fastest</td>
          </tr>
          {shortest.map((r, i) => (
            <tr key={r['Reference No.']}>
              <td className="rank-cell green-text">{i + 1}</td>
              <td><a className="ref-link" href={r.URL} target="_blank" rel="noreferrer">{r['Reference No.']}</a></td>
              <td>{r.Applicant}</td>
              <td style={{ whiteSpace: 'nowrap' }}>{r['Received']}</td>
              <td style={{ whiteSpace: 'nowrap' }}>{r['Determined Date']}</td>
              <td style={{ whiteSpace: 'nowrap' }}>
                <span className="days-badge days-fast">{r.processingDays}d</span>
                <span className="days-mo">({(r.processingDays/30.4).toFixed(1)}mo)</span>
              </td>
            </tr>
          ))}
          <tr className="section-divider-row">
            <td colSpan={6} className="section-label red-text">5 Slowest</td>
          </tr>
          {longest.map((r, i) => (
            <tr key={r['Reference No.']}>
              <td className="rank-cell red-text">{i + 1}</td>
              <td><a className="ref-link" href={r.URL} target="_blank" rel="noreferrer">{r['Reference No.']}</a></td>
              <td>{r.Applicant}</td>
              <td style={{ whiteSpace: 'nowrap' }}>{r['Received']}</td>
              <td style={{ whiteSpace: 'nowrap' }}>{r['Determined Date']}</td>
              <td style={{ whiteSpace: 'nowrap' }}>
                <span className="days-badge days-slow">{r.processingDays}d</span>
                <span className="days-mo">({(r.processingDays/30.4).toFixed(1)}mo)</span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function MulMacTimingChart({ records }) {
  const histData = useMemo(() => buildCategoryHistogram(records), [records])

  const mulDays = records.filter(r => r.processingDays != null && r.category === 'mul').map(r => r.processingDays)
  const macDays = records.filter(r => r.processingDays != null && r.category === 'mac').map(r => r.processingDays)
  const mulStats = calcStats(mulDays)
  const macStats = calcStats(macDays)

  return (
    <div className="chart-card wide">
      <div className="chart-title">Processing Time: MUL vs MAC — Determined Applications</div>

      {mulStats && macStats && (
        <div className="timing-insight" style={{ marginBottom: 16 }}>
          <strong>Key difference:</strong> MAC applications cluster strongly in the 1–1.5 year range.
          MUL applications are more spread out with a longer tail — more very fast (&lt;4 months)
          but also more taking over 18 months.
        </div>
      )}

      <div className="timing-panels">
        <TopBottomPanel records={records} category="mul" color="#003366" stats={mulStats || {}} />
        <TopBottomPanel records={records} category="mac" color="#1a6b5a" stats={macStats || {}} />
      </div>

      <ResponsiveContainer width="100%" height={200}>
        <BarChart data={histData} margin={{ left: 4, right: 20, top: 4, bottom: 4 }} barGap={3}>
          <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#bbb' }} axisLine={false} tickLine={false} />
          <YAxis hide />
          <Tooltip content={<SimpleTooltip />} cursor={{ fill: 'transparent' }} />
          <Bar dataKey="MUL" fill="#4299e1" radius={[3, 3, 0, 0]} />
          <Bar dataKey="MAC" fill="#48bb78" radius={[3, 3, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
      <div className="chart-legend">
        <span className="legend-dot" style={{ background: '#4299e1' }} /> MUL &nbsp;
        <span className="legend-dot" style={{ background: '#48bb78' }} /> MAC
      </div>
    </div>
  )
}

// ── Infrastructure section ────────────────────────────────────────────────────

const INFRA_KEYWORDS = [
  'jetty', 'pier', 'bridge', 'cable', 'pipeline', 'port', 'harbour', 'harbor',
  'quay', 'revetment', 'breakwater', 'slipway', 'weir', 'pontoon', 'marina',
  'dock', 'outfall', 'culvert', 'seawall', 'groynes', 'groin',
]

function isInfra(r) {
  if (r.schedList.includes('9') || r.schedList.includes('13')) return true
  const lower = r.Activity.toLowerCase()
  return INFRA_KEYWORDS.some(kw => lower.includes(kw))
}

function InfrastructureSection({ records }) {
  const infraRecords = useMemo(() => records.filter(isInfra), [records])
  const determined = infraRecords.filter(r => r.processingDays != null)
  const avgDays = determined.length
    ? Math.round(determined.reduce((s, r) => s + r.processingDays, 0) / determined.length)
    : null
  const rfiCount = infraRecords.filter(r => r.rfi_issued).length
  const rfiPct = infraRecords.length ? Math.round(rfiCount / infraRecords.length * 100) : 0

  if (!infraRecords.length) return null

  return (
    <div className="section-block">
      <div className="section-block-header">
        <div className="section-block-title">Infrastructure Applications</div>
        <div className="section-block-sub">Schedule 9 · Schedule 13 (Submarine Cable) · keyword-matched activities (jetty, pier, bridge, cable, pipeline, port…)</div>
      </div>
      <div className="stat-grid" style={{ gridTemplateColumns: 'repeat(4, 1fr)' }}>
        <div className="stat-card">
          <div className="stat-value">{infraRecords.length}</div>
          <div className="stat-sub">{Math.round(infraRecords.length / records.length * 100)}% of filtered set</div>
          <div className="stat-label">Infrastructure Applications</div>
        </div>
        <div className="stat-card">
          <div className="stat-value">{avgDays ? `${avgDays}d` : '—'}</div>
          {avgDays && <div className="stat-sub">{(avgDays / 30.4).toFixed(1)} months · {determined.length} determined</div>}
          <div className="stat-label">Avg Processing</div>
        </div>
        <div className="stat-card">
          <div className="stat-value">{infraRecords.filter(r => r.category === 'mul').length}</div>
          <div className="stat-sub">{infraRecords.filter(r => r.category === 'mac').length} MAC</div>
          <div className="stat-label">MUL Applications</div>
        </div>
        <div className="stat-card">
          <div className="stat-value">{rfiCount}</div>
          <div className="stat-sub">{rfiPct}% RFI rate</div>
          <div className="stat-label">Received RFI</div>
        </div>
      </div>
      <div className="charts-grid" style={{ marginBottom: 16 }}>
        <StatusBreakdown records={infraRecords} />
        <CountyChart records={infraRecords} />
        <ProcessingTimeChart records={infraRecords} />
      </div>
      <ApplicationsTable records={infraRecords} />
    </div>
  )
}

// ── Oldest / Newest section ───────────────────────────────────────────────────

function OldestNewestSection({ records }) {
  const today = useMemo(() => new Date(), [])

  const byCategory = useMemo(() => {
    const result = {}
    ;['mul', 'mac'].forEach(cat => {
      const recs = records.filter(r => r.category === cat && r.receivedDate)
      const sorted = [...recs].sort((a, b) => a.receivedDate - b.receivedDate)
      const oldest = sorted.slice(0, 5)
      const newest = sorted.slice(-5).reverse()

      const pendingOldest = oldest.filter(r => r.processingDays == null)
      const avgAgeDays = pendingOldest.length
        ? Math.round(pendingOldest.reduce((s, r) => s + daysBetween(r.receivedDate, today), 0) / pendingOldest.length)
        : null

      result[cat] = { oldest, newest, avgAgeDays }
    })
    return result
  }, [records, today])

  return (
    <div className="section-block">
      <div className="section-block-header">
        <div className="section-block-title">Oldest &amp; Newest Applications</div>
        <div className="section-block-sub">5 earliest and 5 most recent applications by received date, per licence type</div>
      </div>
      <div className="timing-panels">
        {['mul', 'mac'].map(cat => {
          const { oldest, newest, avgAgeDays } = byCategory[cat]
          return (
            <div key={cat} className="timing-panel">
              <div className="timing-panel-header">
                <span className="timing-badge" style={{ background: cat === 'mul' ? '#ebf8ff' : '#f0fff4', color: cat === 'mul' ? '#2b6cb0' : '#276749' }}>
                  {cat.toUpperCase()}
                </span>
                {avgAgeDays && (
                  <div className="timing-panel-stats">
                    <div className="tp-stat">
                      <span>{avgAgeDays}d</span>
                      <span>avg age of pending (oldest 5)</span>
                    </div>
                    <div className="tp-divider" />
                    <div className="tp-stat">
                      <span>{(avgAgeDays / 30.4).toFixed(1)} mo</span>
                      <span>months</span>
                    </div>
                  </div>
                )}
              </div>
              <table className="timing-panel-table">
                <thead>
                  <tr><th>#</th><th>Ref</th><th>Applicant</th><th>Received</th><th>Status</th><th>Age / Days</th></tr>
                </thead>
                <tbody>
                  <tr className="section-divider-row">
                    <td colSpan={6} className="section-label" style={{ color: '#805ad5' }}>5 Oldest (earliest received)</td>
                  </tr>
                  {oldest.map((r, i) => {
                    const age = r.receivedDate ? daysBetween(r.receivedDate, today) : null
                    return (
                      <tr key={r['Reference No.'] + '-old'}>
                        <td className="rank-cell" style={{ color: '#805ad5' }}>{i + 1}</td>
                        <td><a className="ref-link" href={r.URL} target="_blank" rel="noreferrer">{r['Reference No.']}</a></td>
                        <td>{r.Applicant}</td>
                        <td style={{ whiteSpace: 'nowrap' }}>{r['Received']}</td>
                        <td><span className={`badge ${BADGE_CLASS[r.Status] || ''}`}>{r.Status}</span></td>
                        <td style={{ whiteSpace: 'nowrap' }}>
                          {r.processingDays != null
                            ? <><span className="days-badge days-fast">{r.processingDays}d</span><span className="days-mo">det.</span></>
                            : age != null ? <span className="days-badge days-slow">{age}d pending</span> : '—'}
                        </td>
                      </tr>
                    )
                  })}
                  <tr className="section-divider-row">
                    <td colSpan={6} className="section-label" style={{ color: '#2f855a' }}>5 Newest (most recently received)</td>
                  </tr>
                  {newest.map((r, i) => {
                    const age = r.receivedDate ? daysBetween(r.receivedDate, today) : null
                    return (
                      <tr key={r['Reference No.'] + '-new'}>
                        <td className="rank-cell" style={{ color: '#2f855a' }}>{i + 1}</td>
                        <td><a className="ref-link" href={r.URL} target="_blank" rel="noreferrer">{r['Reference No.']}</a></td>
                        <td>{r.Applicant}</td>
                        <td style={{ whiteSpace: 'nowrap' }}>{r['Received']}</td>
                        <td><span className={`badge ${BADGE_CLASS[r.Status] || ''}`}>{r.Status}</span></td>
                        <td style={{ whiteSpace: 'nowrap' }}>
                          {r.processingDays != null
                            ? <><span className="days-badge days-fast">{r.processingDays}d</span><span className="days-mo">det.</span></>
                            : age != null ? <span className="days-badge" style={{ background: '#c6f6d5', color: '#22543d' }}>{age}d pending</span> : '—'}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )
        })}
      </div>
    </div>
  )
}

// ── Insight banner ─────────────────────────────────────────────────────────────

function Insights({ records }) {
  const mulRFI   = records.filter(r => r.category === 'mul' && r.rfi_issued).length
  const mulTotal = records.filter(r => r.category === 'mul').length
  const mulPct   = mulTotal ? Math.round(100 * mulRFI / mulTotal) : 0
  const highRisk = useMemo(() => buildActivityRFIData(records).filter(d => d.rfiRate >= 50).map(d => d.name), [records])

  if (!records.length) return null

  return (
    <div className="insight-banner">
      <div className="insight-title">Key Findings &amp; Notes</div>
      <div className="insight-chips">
        <div className="insight-chip orange">
          <strong>RFI: MUL applications only</strong>
          <span>MAC applications have 0% RFI rate. All {mulRFI} RFIs were on MUL applications ({mulPct}% of MULs). {highRisk.length > 0 && `Highest-risk activity types: ${highRisk.join(', ')}.`}</span>
        </div>
        <div className="insight-chip blue">
          <strong>Prioritisation criteria not per-application</strong>
          <span>MARA publishes a scoring framework (National/European priorities, Policy, Assessment Status, Age) but individual application scores are not publicly available in the data.</span>
        </div>
        <div className="insight-chip teal">
          <strong>Consultation: status vs. history</strong>
          <span>"Consultation Open/Closed" reflects the current stage. Many determined applications also went through public consultation — check the Public Consultation chart for the full picture.</span>
        </div>
      </div>
    </div>
  )
}

// ── Stat cards ────────────────────────────────────────────────────────────────

function StatCards({ records }) {
  const byStatus   = useMemo(() => {
    const m = {}
    records.forEach(r => { m[r.Status] = (m[r.Status] || 0) + 1 })
    return m
  }, [records])
  const determined  = records.filter(r => r.processingDays != null)
  const avgDays     = determined.length
    ? Math.round(determined.reduce((s, r) => s + r.processingDays, 0) / determined.length)
    : null
  const rfiCount    = records.filter(r => r.rfi_issued).length
  const consultCount= records.filter(r => r.had_public_consultation).length
  const mulTotal    = records.filter(r => r.category === 'mul').length
  const rfiPct      = mulTotal ? Math.round((rfiCount / mulTotal) * 100) : 0
  const { perWeek, perMonth } = useMemo(() => calcRates(records), [records])

  const stats = [
    { label: 'Total Applications', value: records.length },
    { label: 'MUL / MAC',          value: `${mulTotal} / ${records.filter(r => r.category === 'mac').length}` },
    { label: 'Avg Processing',     value: avgDays ? `${avgDays}d` : '—', sub: avgDays ? `${(avgDays/30.4).toFixed(1)} months` : null },
    { label: 'Received RFI',       value: rfiCount, sub: `${rfiPct}% of MULs` },
    { label: 'Public Consultation', value: consultCount, sub: `${records.length ? Math.round(consultCount/records.length*100) : 0}% of total` },
  ]

  return (
    <div className="stat-grid">
      {stats.map(s => (
        <div key={s.label} className="stat-card">
          <div className="stat-value">{s.value}</div>
          {s.sub && <div className="stat-sub">{s.sub}</div>}
          <div className="stat-label">{s.label}</div>
        </div>
      ))}
    </div>
  )
}

// ── Table ─────────────────────────────────────────────────────────────────────

const PAGE_SIZE = 20

function ApplicationsTable({ records }) {
  const [page, setPage]     = useState(0)
  const [sortKey, setSortKey] = useState('Received')
  const [sortDir, setSortDir] = useState('desc')

  const sorted = useMemo(() => [...records].sort((a, b) => {
    const isDate = sortKey === 'Received' || sortKey === 'Determined Date'
    const av = isDate ? (parseDate(a[sortKey])?.getTime() || 0) : (a[sortKey] || '').toLowerCase()
    const bv = isDate ? (parseDate(b[sortKey])?.getTime() || 0) : (b[sortKey] || '').toLowerCase()
    if (av < bv) return sortDir === 'asc' ? -1 : 1
    if (av > bv) return sortDir === 'asc' ? 1 : -1
    return 0
  }), [records, sortKey, sortDir])

  const totalPages  = Math.ceil(sorted.length / PAGE_SIZE)
  const pageRecords = sorted.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE)

  function handleSort(key) {
    if (sortKey === key) setSortDir(d => d === 'asc' ? 'desc' : 'asc')
    else { setSortKey(key); setSortDir('asc') }
    setPage(0)
  }

  const Col = ({ label, k }) => (
    <th className={sortKey === k ? 'sorted' : ''} onClick={() => handleSort(k)}>
      {label}<span className="sort-icon">{sortKey === k ? (sortDir === 'asc' ? ' ↑' : ' ↓') : ' ↕'}</span>
    </th>
  )

  return (
    <div className="table-card">
      <div className="table-wrapper">
        <table>
          <thead>
            <tr>
              <Col label="Ref No."    k="Reference No." />
              <Col label="Applicant"  k="Applicant" />
              <Col label="County"     k="County" />
              <th>Activity Type</th>
              <Col label="Received"   k="Received" />
              <Col label="Status"     k="Status" />
              <Col label="Determined" k="Determined Date" />
              <th>Days</th>
              <th>RFI</th>
              <th>Type</th>
            </tr>
          </thead>
          <tbody>
            {pageRecords.map(r => (
              <tr key={r['Reference No.'] + r.URL}>
                <td>
                  <a className="ref-link" href={r.URL} target="_blank" rel="noreferrer">
                    {r['Reference No.']}
                  </a>
                </td>
                <td>{r.Applicant}</td>
                <td>{r.County || '—'}</td>
                <td>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                    {r.activityType !== 'Unclassified' && <span className="badge badge-activity">{r.activityType}</span>}
                    <div className="activity-text">
                      {r.Activity}
                    </div>
                  </div>
                </td>
                <td style={{ whiteSpace: 'nowrap' }}>{r['Received'] !== '-' ? r['Received'] : '—'}</td>
                <td><span className={`badge ${BADGE_CLASS[r.Status] || ''}`}>{r.Status}</span></td>
                <td style={{ whiteSpace: 'nowrap' }}>{r['Determined Date'] !== '-' ? r['Determined Date'] : '—'}</td>
                <td style={{ whiteSpace: 'nowrap', color: 'rgba(255,255,255,0.6)' }}>
                  {r.processingDays != null ? `${r.processingDays}d` : '—'}
                </td>
                <td>
                  {r.rfi_issued
                    ? <span className="badge badge-rfi" title={`${r.rfi_count} RFI round(s)`}>{r.rfi_count > 1 ? `×${r.rfi_count}` : 'RFI'}</span>
                    : <span style={{ color: '#cbd5e0', fontSize: 12 }}>—</span>}
                </td>
                <td>
                  <span className={`badge badge-${r.category}`}>{r.category.toUpperCase()}</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="pagination">
        <span>Showing {page * PAGE_SIZE + 1}–{Math.min((page + 1) * PAGE_SIZE, sorted.length)} of {sorted.length}</span>
        <div className="pagination-buttons">
          <button onClick={() => setPage(0)} disabled={page === 0}>«</button>
          <button onClick={() => setPage(p => p - 1)} disabled={page === 0}>‹</button>
          {Array.from({ length: totalPages }, (_, i) => i)
            .filter(i => Math.abs(i - page) <= 2)
            .map(i => (
              <button key={i} className={i === page ? 'active' : ''} onClick={() => setPage(i)}>{i + 1}</button>
            ))}
          <button onClick={() => setPage(p => p + 1)} disabled={page >= totalPages - 1}>›</button>
          <button onClick={() => setPage(totalPages - 1)} disabled={page >= totalPages - 1}>»</button>
        </div>
      </div>
    </div>
  )
}

// ── App ───────────────────────────────────────────────────────────────────────

export default function App() {
  const [search, setSearch]           = useState('')
  const [statusFilter, setStatus]     = useState('')
  const [countyFilter, setCounty]     = useState('')
  const [categoryFilter, setCategory] = useState('')
  const [rfiFilter, setRfi]           = useState('')
  const [activityFilter, setActivity] = useState('')

  const allStatuses    = useMemo(() => [...new Set(allRecords.map(r => r.Status))].sort(), [])
  const allCounties    = useMemo(() => {
    const set = new Set()
    allRecords.forEach(r => r.County?.split(',').forEach(c => { const t = c.trim(); if (t) set.add(t) }))
    return [...set].sort()
  }, [])
  const allActivities  = useMemo(() => [...new Set(allRecords.map(r => r.activityType))].sort(), [])

  const filtered = useMemo(() => {
    const q = search.toLowerCase()
    return allRecords.filter(r => {
      if (statusFilter   && r.Status !== statusFilter)   return false
      if (categoryFilter && r.category !== categoryFilter) return false
      if (activityFilter && r.activityType !== activityFilter) return false
      if (countyFilter   && !r.County?.split(',').map(c => c.trim()).includes(countyFilter)) return false
      if (rfiFilter === 'yes' && !r.rfi_issued) return false
      if (rfiFilter === 'no'  &&  r.rfi_issued) return false
      if (q && !(
        r['Reference No.'].toLowerCase().includes(q) ||
        r.Applicant.toLowerCase().includes(q) ||
        r.Activity.toLowerCase().includes(q) ||
        r.County.toLowerCase().includes(q)
      )) return false
      return true
    })
  }, [search, statusFilter, countyFilter, categoryFilter, rfiFilter, activityFilter])

  return (
    <div className="app">
      <div className="header">
        <div>
          <h1>MARA Applications Dashboard</h1>
          <p>Maritime Area Regulatory Authority — Applications &amp; Determinations</p>
        </div>
      </div>

      <StatCards records={filtered} />

      <div className="charts-grid">
        <StatusBreakdown     records={filtered} />
        <TypeBreakdown       records={filtered} />
        <CountyChart         records={filtered} />
        <ConsultationChart   records={filtered} />
        <ActivityRFIChart    records={filtered} />
        <ProcessingTimeChart records={filtered} />
        <MulMacTimingChart   records={filtered} />
        <Timeline            records={allRecords} />
      </div>

      <Insights records={filtered} />

      <InfrastructureSection records={filtered} />

      <OldestNewestSection records={filtered} />

      <div className="filters">
        <div className="filter-group">
          <label>Search</label>
          <input
            type="text"
            placeholder="Ref No., applicant, activity, county…"
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
        </div>
        <div className="filter-group">
          <label>Status</label>
          <select value={statusFilter} onChange={e => setStatus(e.target.value)}>
            <option value="">All statuses</option>
            {allStatuses.map(s => <option key={s}>{s}</option>)}
          </select>
        </div>
        <div className="filter-group">
          <label>Activity Type</label>
          <select value={activityFilter} onChange={e => setActivity(e.target.value)}>
            <option value="">All types</option>
            {allActivities.map(a => <option key={a}>{a}</option>)}
          </select>
        </div>
        <div className="filter-group">
          <label>County</label>
          <select value={countyFilter} onChange={e => setCounty(e.target.value)}>
            <option value="">All counties</option>
            {allCounties.map(c => <option key={c}>{c}</option>)}
          </select>
        </div>
        <div className="filter-group">
          <label>Licence Type</label>
          <select value={categoryFilter} onChange={e => setCategory(e.target.value)}>
            <option value="">MUL + MAC</option>
            <option value="mul">MUL only</option>
            <option value="mac">MAC only</option>
          </select>
        </div>
        <div className="filter-group">
          <label>RFI</label>
          <select value={rfiFilter} onChange={e => setRfi(e.target.value)}>
            <option value="">All</option>
            <option value="yes">RFI issued</option>
            <option value="no">No RFI</option>
          </select>
        </div>
        <div className="filter-count">{filtered.length} results</div>
      </div>

      <ApplicationsTable records={filtered} />
    </div>
  )
}
