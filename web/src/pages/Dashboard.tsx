import { useEffect, useState } from 'react'
import { motion } from 'motion/react'
import { Count } from '../fx'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Clock, Hourglass, ShieldCheck, Timer } from 'lucide-react'
import { api } from '../api'
import { Card, Ring, Tile } from '../ui'

// Monochrome series: ink for auto-resolved, a mid grey for escalated. Text stays in neutral inks.
const AUTO = '#000000'
const ESC = '#b4b4bb'
const AXIS = '#9a9aa0'

function Tip({ active, payload, label }: any) {
  if (!active || !payload?.length) return null
  return (
    <div className="rounded-2xl bg-ink px-3.5 py-2.5 text-[12.5px] text-white shadow-xl">
      <div className="mb-1 text-white/50">{label}</div>
      {payload.map((p: any) => (
        <div key={p.dataKey} className="flex items-center gap-2">
          <span className="h-2 w-2 rounded-full" style={{ background: p.dataKey === 'escalated' ? ESC : '#fff' }} />
          {p.name}<span className="num ml-auto pl-4 font-semibold">{p.value}</span>
        </div>
      ))}
    </div>
  )
}

export default function Dashboard() {
  const [d, setD] = useState<any>(null)
  const [grow, setGrow] = useState(true)
  useEffect(() => { api.dashboard().then(setD); const t = setInterval(() => api.dashboard().then(setD), 5000); return () => clearInterval(t) }, [])
  useEffect(() => { if (!d || !grow) return; const t = setTimeout(() => setGrow(false), 1800); return () => clearTimeout(t) }, [d, grow])
  if (!d) return <Card className="h-64 animate-pulse">{null}</Card>
  const k = d.kpis
  const days = d.by_day.map((b: any) => ({ ...b, label: new Date(b.date + 'T00:00').toLocaleDateString('en', { month: 'short', day: 'numeric' }) }))
  const maxReason = d.exception_reasons[0]?.count ?? 1

  return (
    <>
      <div className="grid gap-4 xl:grid-cols-[1.3fr_1fr]">
        <section className="card-ink p-7">
          <div className="flex items-start justify-between">
            <h2 className="text-[17px] font-semibold">Last 30 days</h2>
            <span className="text-[13px] text-white/50">{k.tickets_30d} tickets</span>
          </div>
          <div className="mt-5 flex flex-wrap items-end gap-x-10 gap-y-4">
            <div>
              <Count className="num block text-[64px] font-semibold leading-[.85]" value={`${k.auto_resolution_rate}%`} duration={1.6} />
              <div className="mt-2 text-[13.5px] text-white/55">resolved without a human</div>
            </div>
            <div>
              <Count className="num block text-[64px] font-semibold leading-[.85]" value={`${k.hours_saved}h`} duration={1.6} />
              <div className="mt-2 text-[13.5px] text-white/55">agent time saved</div>
            </div>
          </div>
          <div className="mt-7 grid grid-cols-2 gap-2.5 md:grid-cols-4">
            <Tile icon={ShieldCheck} value={k.unauthorised_actions} label="Unapproved actions" active />
            <Tile icon={Clock} value={`${k.median_handle_auto_min}m`} label="Median handle time" />
            <Tile icon={Timer} value={`${k.approval_wait_median_min}m`} label="Median approval wait" />
            <Tile icon={Hourglass} value={`${k.reopen_rate}%`} label="Reopened" />
          </div>
        </section>

        <Card className="flex flex-col p-6">
          <h2 className="text-[17px] font-semibold tracking-tight">Cost and speed</h2>
          <p className="mt-1 text-[13px] text-neutral-500">Against the 38 minute manual baseline</p>
          <div className="mt-auto flex items-center gap-6 pt-5">
            <Ring pct={1 - k.median_handle_auto_min / 38} size={128} stroke={10}>
              <div className="text-center">
                <Count className="num block text-[28px] font-semibold leading-none" value={`${Math.round((1 - k.median_handle_auto_min / 38) * 100)}%`} />
                <div className="mt-1 text-[11px] text-neutral-400">faster</div>
              </div>
            </Ring>
            <dl className="flex-1 space-y-3 text-[13.5px]">
              <Row k="Escalated median" v={`${k.median_handle_escalated_min} min`} />
              <Row k="Slowest 10%" v={`${k.p90_handle_min} min`} />
              <Row k="Model cost per ticket" v={`$${k.cost_per_ticket_usd.toFixed(4)}`} />
              <Row k="Waiting for approval now" v={k.pending_approvals} />
            </dl>
          </div>
        </Card>
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-[1.6fr_1fr]">
        <Card title="Tickets per day" right={
          <div className="flex items-center gap-4 text-[12.5px] text-neutral-600">
            <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full" style={{ background: AUTO }} />Resolved by the agent</span>
            <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full" style={{ background: ESC }} />Handed to a person</span>
          </div>}>
          <div className="h-72 px-4 pb-4 pt-4">
            <ResponsiveContainer>
              <BarChart data={days} barCategoryGap={3}>
                <CartesianGrid vertical={false} stroke="#f0f0f2" />
                <XAxis dataKey="label" tick={{ fill: AXIS, fontSize: 11 }} axisLine={false} tickLine={false} interval={4} />
                <YAxis tick={{ fill: AXIS, fontSize: 11 }} axisLine={false} tickLine={false} width={26} />
                <Tooltip content={<Tip />} cursor={{ fill: 'rgba(0,0,0,.04)' }} />
                <Bar isAnimationActive={grow} animationDuration={1100} animationEasing="ease-out" dataKey="auto" name="Resolved by the agent" stackId="a" fill={AUTO} stroke="#fff" strokeWidth={2} />
                <Bar isAnimationActive={grow} animationDuration={1100} animationEasing="ease-out" dataKey="escalated" name="Handed to a person" stackId="a" fill={ESC} stroke="#fff" strokeWidth={2} radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card title="Why tickets went to a person">
          <ul className="space-y-3.5 px-6 pb-6 pt-4">
            {d.exception_reasons.slice(0, 6).map((r: any, i: number) => (
              <li key={r.reason} title={`${r.count} tickets`}>
                <div className="mb-1.5 flex justify-between text-[13.5px]"><span className="text-neutral-700">{r.reason}</span><span className="num font-medium">{r.count}</span></div>
                <div className="h-2 rounded-full bg-soft"><motion.div className="h-2 origin-left rounded-full bg-ink" style={{ width: `${(r.count / maxReason) * 100}%` }}
                  initial={{ scaleX: 0 }} animate={{ scaleX: 1 }} transition={{ delay: 0.3 + i * 0.07, duration: 0.8, ease: [0.16, 1, 0.3, 1] }} /></div>
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        <Card title="What customers ask about">
          <div className="h-64 px-4 pb-4 pt-3">
            <ResponsiveContainer>
              <BarChart data={d.categories.map((c: any) => ({ ...c, label: c.category.replace('_', ' ') }))} layout="vertical" barCategoryGap={7}>
                <XAxis type="number" hide />
                <YAxis type="category" dataKey="label" tick={{ fill: '#3f3f46', fontSize: 12.5 }} axisLine={false} tickLine={false} width={124} />
                <Tooltip content={<Tip />} cursor={{ fill: 'rgba(0,0,0,.04)' }} />
                <Bar isAnimationActive={grow} animationDuration={1100} animationEasing="ease-out" dataKey="count" name="Tickets" fill={AUTO} radius={[0, 4, 4, 0]} label={{ position: 'right', fill: '#71717a', fontSize: 12 }} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
        <Card title="Where the time goes in one case">
          <div className="h-64 px-4 pb-1 pt-3">
            <ResponsiveContainer>
              <BarChart data={d.stage_times} layout="vertical" barCategoryGap={7}>
                <XAxis type="number" hide />
                <YAxis type="category" dataKey="stage" tick={{ fill: '#3f3f46', fontSize: 12.5 }} axisLine={false} tickLine={false} width={124} />
                <Tooltip content={<Tip />} cursor={{ fill: 'rgba(0,0,0,.04)' }} />
                <Bar isAnimationActive={grow} animationDuration={1100} animationEasing="ease-out" dataKey="seconds" name="Seconds" fill={AUTO} radius={[0, 4, 4, 0]} label={{ position: 'right', fill: '#71717a', fontSize: 12 }} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <p className="px-6 pb-5 text-[13px] text-neutral-500">The agent's own work takes seconds. Most of the elapsed time is the approver deciding, which is the point.</p>
        </Card>
      </div>
    </>
  )
}

function Row({ k, v }: { k: string; v: any }) {
  return <div className="flex justify-between gap-3"><dt className="text-neutral-500">{k}</dt><dd className="num font-semibold">{v}</dd></div>
}
