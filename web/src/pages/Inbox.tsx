import { useEffect, useMemo, useState } from 'react'
import { motion } from 'motion/react'
import { CheckCircle2, Globe, Loader, Mail, MessageSquare, Play, Sparkles, UserRound, X } from 'lucide-react'
import { api, ago, type Ticket } from '../api'
import { Button, Card, Chip, Ring, StatusChip, Tile } from '../ui'
import { Count } from '../fx'
import { SectionTitle, go } from '../App'

const SLA_H: Record<string, number> = { Enterprise: 1, Business: 4, Starter: 24 }
const CH: Record<string, any> = { email: Mail, web: Globe, chat: MessageSquare }
const CH_LABEL: Record<string, string> = { email: 'Email', web: 'Web form', chat: 'Chat' }
const DONE = ['resolved', 'escalated']

function slaLeft(t: Ticket) {
  const total = SLA_H[t.tier] * 3600
  const left = Math.max(0, total - (Date.now() - new Date(t.received).getTime()) / 1000)
  return { total, left, pct: left / total }
}

function fmtLeft(s: number) {
  return s > 3600 ? `${Math.floor(s / 3600)}h` : `${Math.max(1, Math.floor(s / 60))}m`
}

export default function Inbox({ engine }: { engine: string }) {
  const [tickets, setTickets] = useState<Ticket[]>([])
  const [dash, setDash] = useState<any>(null)
  const [starting, setStarting] = useState<string | null>(null)

  const load = () => api.tickets().then(setTickets)
  useEffect(() => { load(); api.dashboard().then(setDash); const t = setInterval(load, 2000); return () => clearInterval(t) }, [])

  const run = async (t: Ticket) => {
    setStarting(t.id)
    const r = await api.run(t.id, engine)
    go(`/case/${r.case_id}`)
  }

  const open = tickets.filter(t => !DONE.includes(t.status))
  const waiting = tickets.filter(t => t.status === 'awaiting_approval').length
  const resolved = tickets.filter(t => t.status === 'resolved').length
  const working = tickets.filter(t => t.status === 'running' || t.status === 'awaiting_approval').length
  const handed = tickets.filter(t => t.status === 'escalated').length
  const inSla = open.filter(t => slaLeft(t).pct > 0.2).length

  return (
    <>
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[1.15fr_1fr_.85fr]">
        <Card ink className="p-6">
          <div className="flex items-start justify-between">
            <h2 className="text-[17px] font-semibold">Today's queue</h2>
            <span className="text-[13px] text-white/50">{engine === 'trueforge' ? 'TrueForge agent' : 'Pipeline engine'}</span>
          </div>
          <div className="mt-5 flex items-end gap-6">
            <div className="flex items-end gap-2.5">
              <Count className="num text-[56px] font-semibold leading-[.85]" value={open.length} />
              <span className="pb-1 text-[13px] leading-tight text-white/55">tickets<br />open</span>
            </div>
            <div className="mb-1 h-10 w-px bg-white/15" />
            <div className="flex items-end gap-2.5">
              <Count className={`num text-[56px] font-semibold leading-[.85] transition-colors ${waiting ? 'text-ember' : ''}`} value={waiting} />
              <span className="pb-1 text-[13px] leading-tight text-white/55">waiting<br />on you</span>
            </div>
          </div>
          <div className="mt-6 grid grid-cols-3 gap-2.5">
            <Tile icon={CheckCircle2} value={resolved} label="Resolved" active />
            <Tile icon={Loader} value={working} label="In progress" />
            <Tile icon={UserRound} value={handed} label="With a specialist" />
          </div>
        </Card>

        <TrendCard dash={dash} />

        <Card className="flex flex-col p-6">
          <h2 className="text-[17px] font-semibold tracking-tight">SLA health</h2>
          <p className="mt-1 text-[13px] text-neutral-500">Open tickets with more than a fifth of their response window left</p>
          <div className="mt-auto flex items-center justify-between pt-4">
            <ul className="space-y-2.5 text-[13.5px]">
              <li className="flex items-center gap-2"><span className="h-2 w-2 rounded-full bg-ink" />Enterprise, 1 hour</li>
              <li className="flex items-center gap-2"><span className="h-2 w-2 rounded-full bg-neutral-400" />Business, 4 hours</li>
              <li className="flex items-center gap-2"><span className="h-2 w-2 rounded-full bg-neutral-200" />Starter, 24 hours</li>
            </ul>
            <Ring pct={open.length ? inSla / open.length : 1} size={116} stroke={9}>
              <div className="text-center">
                <Count className="num block text-[26px] font-semibold leading-none" value={`${open.length ? Math.round((inSla / open.length) * 100) : 100}%`} />
                <div className="mt-1 text-[11px] text-neutral-400">on time</div>
              </div>
            </Ring>
          </div>
        </Card>
      </div>

      <SectionTitle right={<span className="text-[13px] text-neutral-500">Email, web form and chat arrive in one queue</span>}>Queue</SectionTitle>
      <Card className="divide-y divide-line overflow-hidden">
        {tickets.map((t, i) => {
          const Icon = CH[t.channel] ?? Globe
          const done = DONE.includes(t.status)
          const s = slaLeft(t)
          const urgent = !done && s.pct < 0.25
          return (
            <motion.div key={t.id} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: i * 0.03 }}
              className="group flex items-center gap-5 px-6 py-4 transition-colors hover:bg-soft/60">
              <Ring pct={done ? 1 : s.pct} size={46} stroke={4} color={done ? '#000' : urgent ? '#ff8a3d' : '#000'}>
                <span className="text-[11px] font-semibold">{done ? <CheckCircle2 className="h-4 w-4" /> : fmtLeft(s.left)}</span>
              </Ring>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2.5">
                  <span className="truncate text-[15.5px] font-semibold tracking-tight">{t.subject}</span>
                  {t.language !== 'en' && <Chip tone="line">{t.language === 'es' ? 'Spanish' : t.language}</Chip>}
                </div>
                <p className="mt-1 truncate text-[13.5px] text-neutral-500">
                  <span className="text-neutral-800">{t.customer.contact}</span>, {t.customer.name}. {t.body}
                </p>
              </div>
              <div className="hidden shrink-0 items-center gap-2 lg:flex">
                <Chip tone="plain"><Icon className="h-3.5 w-3.5" />{CH_LABEL[t.channel]}</Chip>
                <Chip tone={t.tier === 'Enterprise' ? 'ink' : 'line'}>{t.tier}</Chip>
              </div>
              <div className="flex w-36 shrink-0 flex-col items-end gap-1.5">
                <StatusChip status={t.status} />
                <span className="text-[12px] text-neutral-400">{t.id}, {ago(t.received)}</span>
              </div>
              <div className="w-[132px] shrink-0 text-right">
                {t.case && t.status !== 'new' ? (
                  <Button variant="line" size="sm" onClick={() => go(done ? `/report/${t.case!.id}` : `/case/${t.case!.id}`)}>
                    {done ? 'Read report' : t.status === 'awaiting_approval' ? 'Review' : 'Watch live'}
                  </Button>
                ) : (
                  <Button size="sm" disabled={starting === t.id} onClick={() => run(t)}><Play className="h-3.5 w-3.5" fill="currentColor" />Run agent</Button>
                )}
              </div>
            </motion.div>
          )
        })}
      </Card>
    </>
  )
}

/** Auto-resolution rate per day for the last 7 days, drawn as a quiet monochrome line. */
function TrendCard({ dash }: { dash: any }) {
  const [hover, setHover] = useState<number | null>(null)
  const pts = useMemo(() => {
    const days = (dash?.by_day ?? []).slice(-8, -1)
    return days.map((d: any) => ({ label: new Date(d.date + 'T00:00').toLocaleDateString('en', { weekday: 'short' }).slice(0, 2), rate: Math.round((d.auto / Math.max(1, d.auto + d.escalated)) * 100), n: d.auto + d.escalated }))
  }, [dash])
  const W = 320, H = 120
  const xs = (i: number) => 12 + (i * (W - 24)) / Math.max(1, pts.length - 1)
  const ys = (v: number) => H - 10 - ((v - 40) / 60) * (H - 24)
  const path = pts.map((p: any, i: number) => {
    if (!i) return `M ${xs(0)} ${ys(p.rate)}`
    const px = xs(i - 1), py = ys(pts[i - 1].rate), x = xs(i), y = ys(p.rate)
    return `C ${(px + x) / 2} ${py}, ${(px + x) / 2} ${y}, ${x} ${y}`
  }).join(' ')
  const sel = hover ?? pts.length - 1
  const avg = pts.length ? Math.round(pts.reduce((a: number, p: any) => a + p.rate, 0) / pts.length) : 0
  return (
    <Card className="p-6">
      <div className="flex items-start justify-between">
        <div>
          <h2 className="text-[17px] font-semibold tracking-tight">Resolved without a human</h2>
          <p className="mt-1 text-[13px] text-neutral-500">Share of tickets closed by the agent, last 7 days</p>
        </div>
        <Count className="num shrink-0 pl-3 text-[26px] font-semibold" value={`${avg}%`} />
      </div>
      <div className="relative mt-3" onMouseLeave={() => setHover(null)}>
        <svg viewBox={`0 0 ${W} ${H}`} className="h-[120px] w-full overflow-visible" preserveAspectRatio="none" role="img" aria-label={`Auto-resolution averaged ${avg}% over 7 days`}>
          <defs>
            <clipPath id="trend-reveal"><motion.rect x="0" y="-10" height={H + 20} initial={{ width: 0 }} animate={{ width: pts.length ? W : 0 }} transition={{ duration: 1.4, ease: [0.65, 0, 0.35, 1], delay: 0.2 }} /></clipPath>
            <linearGradient id="trend-fill" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#000" stopOpacity=".09" /><stop offset="1" stopColor="#000" stopOpacity="0" /></linearGradient>
          </defs>
          {[50, 75, 100].map(g => <line key={g} x1="0" x2={W} y1={ys(g)} y2={ys(g)} stroke="#f0f0f2" />)}
          <g clipPath="url(#trend-reveal)">
            {pts.length > 1 && <path d={`${path} L ${xs(pts.length - 1)} ${H} L ${xs(0)} ${H} Z`} fill="url(#trend-fill)" />}
            <path d={path} fill="none" stroke="#000" strokeWidth="2" vectorEffect="non-scaling-stroke" />
          </g>
          {pts[sel] && <line x1={xs(sel)} x2={xs(sel)} y1={8} y2={H - 6} stroke="#d4d4d8" strokeDasharray="3 3" vectorEffect="non-scaling-stroke" />}
          {pts.map((_: any, i: number) => (
            <rect key={i} x={xs(i) - 20} y={0} width={40} height={H} fill="transparent" onMouseEnter={() => setHover(i)} />
          ))}
        </svg>
        {pts[sel] && <>
          <motion.span className="pointer-events-none absolute h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-ink shadow-[0_2px_8px_rgba(0,0,0,.3)]"
            initial={false} animate={{ left: `${(xs(sel) / W) * 100}%`, top: `${(ys(pts[sel].rate) / H) * 120}px` }} transition={{ type: 'spring', stiffness: 400, damping: 32 }} />
          <motion.div className="pointer-events-none absolute -top-3 -translate-x-1/2 whitespace-nowrap rounded-full bg-ink px-2.5 py-1 text-[11.5px] font-medium text-white"
            initial={false} animate={{ left: `${(xs(sel) / W) * 100}%` }} transition={{ type: 'spring', stiffness: 400, damping: 32 }}>{pts[sel].rate}% of {pts[sel].n}</motion.div>
        </>}
        <div className="mt-2 flex justify-between px-1">
          {pts.map((p: any, i: number) => (
            <span key={i} className={`relative grid h-7 w-7 place-items-center rounded-full text-[12px] transition-colors ${i === sel ? 'text-white' : 'text-neutral-500'}`}>
              {i === sel && <motion.span layoutId="trend-day" className="absolute inset-0 rounded-full bg-ink" transition={{ type: 'spring', stiffness: 500, damping: 38 }} />}
              <span className="relative">{p.label}</span>
            </span>
          ))}
        </div>
      </div>
    </Card>
  )
}

const SAMPLES = [
  { email: 'maya@brightline.example', subject: 'Charged twice again?', body: 'We were charged twice for our Business plan this month and the team is locked out of the dashboard again.' },
  { email: 'sam@orbitlabs.example', subject: 'Slow dashboards', body: 'Our dashboards take forever to load today. Any tips?' },
  { email: 'd.okoro@helixfreight.example', subject: 'Change plan', body: 'Please downgrade us to Business from next month.' },
]

export function NewTicket({ onClose, onCreated }: { onClose: () => void; onCreated: (t: Ticket) => void }) {
  const [f, setF] = useState({ email: '', subject: '', body: '', channel: 'web' })
  const [err, setErr] = useState('')
  const submit = async () => {
    setErr('')
    try { onCreated(await api.newTicket(f)) } catch {
      setErr('That email does not belong to a Nimbus customer. Pick one of the examples to fill it in.')
    }
  }
  const field = 'w-full rounded-2xl bg-soft px-4 py-3 text-[14px] outline-none ring-1 ring-transparent transition focus:bg-white focus:ring-neutral-300'
  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
      className="fixed inset-0 z-50 grid place-items-center bg-neutral-900/30 backdrop-blur-sm" onClick={onClose}>
      <motion.div role="dialog" aria-modal="true" aria-label="New ticket" initial={{ y: 16, scale: 0.98 }} animate={{ y: 0, scale: 1 }} exit={{ y: 8, opacity: 0 }}
        className="card w-[560px] max-w-[92vw] rounded-[28px] p-7" onClick={e => e.stopPropagation()}>
        <div className="flex items-start justify-between">
          <div>
            <h2 className="text-[22px] font-semibold tracking-tight">New ticket</h2>
            <p className="mt-1 text-[13.5px] text-neutral-500">Arrives as a web form submission. The agent starts as soon as you submit.</p>
          </div>
          <button onClick={onClose} aria-label="Close" className="grid h-9 w-9 place-items-center rounded-full hover:bg-soft"><X className="h-4 w-4" /></button>
        </div>
        <div className="mt-5 flex flex-wrap gap-2">
          {SAMPLES.map(s => (
            <button key={s.subject} onClick={() => setF({ ...f, ...s })}
              className="inline-flex items-center gap-1.5 rounded-full bg-soft px-3 py-1.5 text-[12.5px] font-medium text-neutral-700 hover:bg-neutral-200">
              <Sparkles className="h-3.5 w-3.5" />{s.subject}
            </button>
          ))}
        </div>
        <div className="mt-4 space-y-3">
          <input value={f.email} onChange={e => setF({ ...f, email: e.target.value })} placeholder="Customer email" className={field} />
          <input value={f.subject} onChange={e => setF({ ...f, subject: e.target.value })} placeholder="Subject" className={field} />
          <textarea value={f.body} onChange={e => setF({ ...f, body: e.target.value })} rows={4} placeholder="What's wrong?" className={field} />
        </div>
        {err && <p className="mt-3 text-[13px] text-deny">{err}</p>}
        <div className="mt-6 flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={submit}><Play className="h-3.5 w-3.5" fill="currentColor" />Submit and run agent</Button>
        </div>
      </motion.div>
    </motion.div>
  )
}
