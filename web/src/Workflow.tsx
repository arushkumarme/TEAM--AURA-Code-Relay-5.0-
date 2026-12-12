import { useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import {
  BookOpen, Brain, Check, CreditCard, FileText, FlaskConical, History, Inbox, LayoutGrid, Lock, LockOpen, Radar, Scale, UserRound, X, Zap,
} from 'lucide-react'
import type { Ev } from './api'

type State = 'idle' | 'active' | 'done' | 'waiting' | 'denied' | 'skipped'

const W = 1120, H = 480, NODE = 56

const NODES: { id: string; x: number; y: number; label: string; icon: any }[] = [
  { id: 'ticket', x: 60, y: 230, label: 'Ticket', icon: Inbox },
  { id: 'crm', x: 170, y: 230, label: 'CRM', icon: UserRound },
  { id: 'triage', x: 280, y: 230, label: 'Triage', icon: Radar },
  { id: 'billing', x: 405, y: 52, label: 'Billing', icon: CreditCard },
  { id: 'workspace', x: 405, y: 166, label: 'Workspace', icon: LayoutGrid },
  { id: 'history', x: 405, y: 280, label: 'History', icon: History },
  { id: 'memory', x: 405, y: 394, label: 'Memory', icon: Brain },
  { id: 'sandbox', x: 530, y: 230, label: 'Sandbox', icon: FlaskConical },
  { id: 'knowledge', x: 640, y: 230, label: 'Knowledge', icon: BookOpen },
  { id: 'policy', x: 750, y: 230, label: 'Policy', icon: Scale },
  { id: 'approval', x: 860, y: 230, label: 'Approval', icon: Lock },
  { id: 'execute', x: 965, y: 230, label: 'Execute', icon: Zap },
  { id: 'report', x: 1065, y: 230, label: 'Report', icon: FileText },
]
const POS = Object.fromEntries(NODES.map(n => [n.id, n]))
const FAN = ['billing', 'workspace', 'history', 'memory']
const EDGES: [string, string][] = [
  ['ticket', 'crm'], ['crm', 'triage'],
  ...FAN.map(f => ['triage', f] as [string, string]),
  ...FAN.map(f => [f, 'sandbox'] as [string, string]),
  ['sandbox', 'knowledge'], ['knowledge', 'policy'], ['policy', 'approval'], ['approval', 'execute'], ['execute', 'report'],
]

function path(a: string, b: string) {
  const p = POS[a], q = POS[b]
  const x1 = p.x + NODE / 2 - 2, x2 = q.x - NODE / 2 + 2, mx = (x1 + x2) / 2
  return `M ${x1} ${p.y} C ${mx} ${p.y}, ${mx} ${q.y}, ${x2} ${q.y}`
}

export function useNodeStates(events: Ev[], evidenceCount: number) {
  return useMemo(() => {
    const has = (f: (e: Ev) => boolean) => events.some(f)
    const toolState = (name: string): State =>
      has(e => e.type === 'tool_result' && e.data?.tool === name) ? 'done' : has(e => e.type === 'tool_call' && e.data?.tool === name) ? 'active' : 'idle'
    const finished = has(e => e.type === 'done')
    const s: Record<string, State> = {}
    const note: Record<string, string> = {}

    s.ticket = events.length ? 'done' : 'idle'
    s.crm = toolState('crm_get_customer')
    const tier = events.find(e => e.type === 'stage' && e.title.startsWith('SLA'))
    if (tier) note.crm = tier.title.replace('SLA set: ', 'SLA ').split(' (')[0]
    s.triage = has(e => e.agent === 'triage' && e.type === 'subagent_done') ? 'done' : has(e => e.agent === 'triage' && e.type === 'subagent_start') ? 'active' : 'idle'
    const tri = events.find(e => e.agent === 'triage' && e.type === 'subagent_done')
    if (tri) note.triage = tri.title.replace(' found', '')

    s.billing = has(e => e.type === 'circuit_open') ? 'denied' : toolState('billing_list_charges')
    const retries = events.filter(e => e.type === 'retry').length
    const ctxEv = events.find(e => e.type === 'context')
    if (retries) note.billing = s.billing === 'done' ? `503, recovered` : `503, retrying`
    if (s.billing === 'done' && ctxEv) note.billing = `${ctxEv.data?.raw_kb} → ${ctxEv.data?.summary_kb} KB`
    s.workspace = toolState('entitlements_get_workspace')
    s.history = toolState('tickets_history')
    s.memory = toolState('memory_recall')
    if (has(e => e.type === 'memory')) note.memory = 'Changed this run'

    const knowledgeStarted = has(e => e.agent === 'knowledge')
    s.sandbox = has(e => e.type === 'verify') ? 'done' : has(e => e.type === 'sandbox' || (e.type === 'tool_call' && e.data?.tool === 'run_sandbox_analysis')) ? 'active' : knowledgeStarted ? 'skipped' : 'idle'
    const dup = events.find(e => e.type === 'verify')?.data?.result?.duplicates?.[0]
    if (dup) note.sandbox = `$${Number(dup.amount).toFixed(0)} proven`
    else if (s.sandbox === 'done') note.sandbox = 'No duplicate'

    s.knowledge = has(e => ['confidence', 'proposals', 'policy'].includes(e.type)) ? 'done' : knowledgeStarted ? 'active' : 'idle'
    if (evidenceCount) note.knowledge = `${evidenceCount} sources`

    const verdicts = events.filter(e => e.type === 'policy')
    const denied = verdicts.filter(e => e.data?.outcome === 'DENY').length
    const req = events.find(e => e.type === 'approval_required')
    const dec = events.find(e => e.type === 'approval_decision')
    const waiting = !!req && !dec
    s.policy = verdicts.length ? (finished || verdicts.length > 1 ? 'done' : 'active') : has(e => e.type === 'proposals') ? 'active' : 'idle'
    if (verdicts.length) note.policy = denied ? `${denied} denied` : `${verdicts.length} passed`
    if (denied && s.policy === 'done') s.policy = 'denied'
    if (has(e => e.type === 'guard')) note.triage = 'Injection flagged'

    s.approval = dec ? (dec.data?.decision === 'approved' ? 'done' : 'denied') : waiting ? 'waiting' : finished ? 'skipped' : 'idle'
    if (waiting) note.approval = 'Your call'
    if (dec) note.approval = `${dec.data?.decision === 'approved' ? 'By' : 'Rejected,'} ${String(dec.data?.by ?? '').split(' ')[0]}`
    if (s.approval === 'skipped') note.approval = denied ? 'Policy denied' : 'Not needed'

    const acts = events.filter(e => e.type === 'action' && !['add_internal_note', 'schedule_followup'].includes(e.data?.action))
    s.execute = acts.length ? (finished ? 'done' : 'active') : finished ? 'skipped' : 'idle'
    if (acts.length) note.execute = `${acts.length} done`

    s.report = has(e => e.type === 'report') ? 'done' : has(e => e.agent === 'report' && e.type === 'subagent_start') ? 'active' : 'idle'
    if (s.report === 'done') note.report = 'Ready'

    if (finished) for (const k of Object.keys(s)) if (s[k] === 'idle') s[k] = 'skipped'
    return { s, note, waiting }
  }, [events, evidenceCount])
}

const ORDER = NODES.map(n => n.id)
const live = (x: State) => x === 'active' || x === 'waiting'
const settled = (x: State) => x === 'done' || x === 'denied'
const INTRO = 0.95

export function WorkflowGraph({ events, evidenceCount }: { events: Ev[]; evidenceCount: number }) {
  const { s, note } = useNodeStates(events, evidenceCount)
  const reduce = useReducedMotion()
  const born = useRef(performance.now())
  const intro = () => performance.now() - born.current < 700

  // Where the agent is right now: the spotlight drifts there.
  const focusId = ORDER.find(id => s[id] === 'waiting') ?? ORDER.find(id => s[id] === 'active')
    ?? (s.report === 'done' ? 'report' : [...ORDER].reverse().find(id => settled(s[id])) ?? 'ticket')
  const focus = POS[focusId]
  const finished = s.report === 'done'

  // Finale: when the report lands, a cold pulse runs back over every path the agent took.
  const [finale, setFinale] = useState(0)
  const reportWas = useRef<State | null>(null)
  useEffect(() => {
    if (s.report === 'done' && reportWas.current !== 'done') setFinale(f => f + 1)
    reportWas.current = s.report
  }, [s.report])
  const finaleDelay = useRef(0)
  if (finale === 1 && finaleDelay.current === 0) finaleDelay.current = intro() ? INTRO + 0.5 : 0.05

  return (
    <div className="relative w-full" style={{ aspectRatio: `${W} / ${H}` }}>
      <svg viewBox={`0 0 ${W} ${H}`} className="absolute inset-0 h-full w-full overflow-visible" aria-hidden>
        <defs>
          <filter id="glow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="4" result="b" /><feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge></filter>
          <filter id="glow-lg" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="7" result="b" /><feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge></filter>
          <radialGradient id="spot-e"><stop offset="0" stopColor="#ff8a3d" stopOpacity=".2" /><stop offset=".55" stopColor="#ff8a3d" stopOpacity=".06" /><stop offset="1" stopColor="#ff8a3d" stopOpacity="0" /></radialGradient>
          <radialGradient id="spot-i"><stop offset="0" stopColor="#5ce1f0" stopOpacity=".2" /><stop offset=".55" stopColor="#5ce1f0" stopOpacity=".06" /><stop offset="1" stopColor="#5ce1f0" stopOpacity="0" /></radialGradient>
        </defs>

        <motion.circle r={230} fill="url(#spot-e)" initial={{ cx: focus.x, cy: focus.y, opacity: 0 }}
          animate={{ cx: focus.x, cy: focus.y, opacity: finished ? 0 : 1 }} transition={{ type: 'spring', stiffness: 45, damping: 16, opacity: { duration: 0.8 } }} />
        <motion.circle r={260} cx={POS.report.x} cy={POS.report.y} fill="url(#spot-i)" initial={{ opacity: 0 }}
          animate={{ opacity: finished ? 1 : 0 }} transition={{ duration: 1.2, delay: finished ? 0.4 : 0 }} />

        {EDGES.map(([a, b]) => (
          <Edge key={a + b} a={a} b={b} sa={s[a]} sb={s[b]} delay={intro() ? 0.15 + (POS[a].x / W) * INTRO : 0} reduce={!!reduce} />
        ))}

        {finale > 0 && !reduce && EDGES.filter(([a, b]) => settled(s[a]) && settled(s[b])).map(([a, b]) => (
          <motion.path key={`f${finale}${a}${b}`} d={path(a, b)} fill="none" stroke="#5ce1f0" strokeWidth={2.6} strokeLinecap="round" filter="url(#glow)"
            initial={{ pathLength: 0.16, pathSpacing: 2, pathOffset: -0.16 }} animate={{ pathOffset: 1.06 }}
            transition={{ duration: 0.55, delay: finaleDelay.current + (POS[a].x / W) * 1.1, ease: 'easeInOut' }} />
        ))}
      </svg>
      {NODES.map(n => <Node key={n.id} n={n} state={s[n.id]} note={note[n.id]} delay={(n.x / W) * INTRO} />)}
    </div>
  )
}

function Edge({ a, b, sa, sb, delay, reduce }: { a: string; b: string; sa: State; sb: State; delay: number; reduce: boolean }) {
  const d = path(a, b)
  const flowing = settled(sa) && live(sb)
  const done = settled(sa) && (settled(sb) || sb === 'skipped')
  const ice = b === 'report' && sb === 'done'
  const dim = sb === 'skipped' || sa === 'skipped'
  const stroke = ice ? '#5ce1f0' : sb === 'denied' ? 'rgba(229,72,77,.7)' : 'rgba(255,255,255,.45)'
  return (
    <g>
      <path d={d} fill="none" stroke={dim ? 'rgba(255,255,255,.08)' : 'rgba(255,255,255,.09)'} strokeWidth={1.3} strokeDasharray={dim ? '4 5' : undefined} />
      {done && !dim && (
        <motion.path d={d} fill="none" stroke={stroke} strokeWidth={1.7} strokeLinecap="round" filter={ice ? 'url(#glow)' : undefined}
          initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.6, delay, ease: [0.65, 0, 0.35, 1] }} />
      )}
      {flowing && <Comet d={d} reduce={reduce} />}
    </g>
  )
}

/** A glowing comet with a fading tail that loops along a live wire. Plain SVG animation, so it runs off the React render loop. */
function Comet({ d, reduce }: { d: string; reduce: boolean }) {
  if (reduce) return <path d={d} fill="none" stroke="#ff8a3d" strokeWidth={2} />
  const seg = (L: number, color: string, width: number, opacity: number, glow?: string) => (
    <path d={d} pathLength={1} fill="none" stroke={color} strokeWidth={width} strokeLinecap="round" opacity={opacity} filter={glow}
      strokeDasharray={`${L} 3`} strokeDashoffset={L}>
      <animate attributeName="stroke-dashoffset" from={L} to={L - 1.35} dur="1.25s" repeatCount="indefinite" calcMode="spline" keyTimes="0;1" keySplines="0.45 0 0.55 1" />
    </path>
  )
  return (
    <g>
      <path d={d} fill="none" stroke="#ff8a3d" strokeOpacity={0.22} strokeWidth={1.6} />
      {seg(0.34, '#ff8a3d', 2, 0.28)}
      {seg(0.18, '#ff8a3d', 2.6, 0.6, 'url(#glow)')}
      {seg(0.035, '#fff1e6', 4, 1, 'url(#glow-lg)')}
    </g>
  )
}

function Node({ n, state, note, delay }: { n: (typeof NODES)[number]; state: State; note?: string; delay: number }) {
  const I = n.id === 'approval' && state === 'done' ? LockOpen : n.icon
  const ice = n.id === 'report' && state === 'done'
  const box = {
    idle: 'bg-graphite-2/80 ring-1 ring-white/[.07] text-white/25',
    active: 'bg-graphite-2 ring-[1.5px] ring-ember text-ember shadow-[0_0_28px_rgba(255,138,61,.55)]',
    done: ice ? 'bg-[#1f2b2d] ring-[1.5px] ring-ice text-ice shadow-[0_0_30px_rgba(92,225,240,.5)]' : 'bg-[#323236] ring-1 ring-white/45 text-white',
    waiting: 'bg-ember text-ink ember-ring',
    denied: 'bg-graphite-2 ring-[1.5px] ring-deny text-deny shadow-[0_0_24px_rgba(229,72,77,.45)]',
    skipped: 'bg-transparent text-white/20 outline-dashed outline-1 outline-white/15',
  }[state]

  // One shockwave each time the node reaches a new meaningful state.
  const prev = useRef(state)
  const [pulse, setPulse] = useState(0)
  useEffect(() => {
    if (prev.current !== state && (settled(state) || state === 'waiting')) setPulse(p => p + 1)
    prev.current = state
  }, [state])
  const wave = ice ? '#5ce1f0' : state === 'denied' ? '#e5484d' : state === 'waiting' ? '#ff8a3d' : '#ffffff'

  return (
    <div className="absolute flex w-[110px] -translate-x-1/2 -translate-y-[28px] flex-col items-center"
      style={{ left: `${(n.x / W) * 100}%`, top: `${(n.y / H) * 100}%` }}>
      <motion.div className="flex flex-col items-center" initial={{ opacity: 0, scale: 0.55, y: 10, filter: 'blur(6px)' }}
        animate={{ opacity: 1, scale: 1, y: 0, filter: 'blur(0px)' }} transition={{ delay, type: 'spring', bounce: 0.35, visualDuration: 0.5 }}>
        <motion.div animate={{ scale: state === 'active' ? 1.07 : 1 }} transition={{ type: 'spring', stiffness: 300, damping: 18 }}
          className={`relative grid h-14 w-14 place-items-center rounded-[18px] transition-[background-color,box-shadow,color] duration-500 ${box}`}>
          {pulse > 0 && (
            <motion.span key={pulse} className="pointer-events-none absolute inset-0 rounded-[18px]" style={{ boxShadow: `0 0 0 2px ${wave}, 0 0 18px ${wave}` }}
              initial={{ scale: 1, opacity: 0.9 }} animate={{ scale: ice ? 2.6 : 1.9, opacity: 0 }} transition={{ duration: ice ? 1.2 : 0.85, ease: [0.16, 1, 0.3, 1] }} />
          )}
          <AnimatePresence mode="popLayout" initial={false}>
            <motion.span key={I === LockOpen ? 'open' : 'icon'} initial={{ scale: 0.4, opacity: 0, rotate: -20 }} animate={{ scale: 1, opacity: 1, rotate: 0 }}
              exit={{ scale: 0.4, opacity: 0 }} transition={{ type: 'spring', bounce: 0.4, visualDuration: 0.35 }}>
              <I className="h-[22px] w-[22px]" strokeWidth={1.8} />
            </motion.span>
          </AnimatePresence>
          <AnimatePresence>
            {state === 'done' && !ice && (
              <motion.span key="ok" className="absolute -right-1.5 -top-1.5 grid h-[18px] w-[18px] place-items-center rounded-full bg-white text-ink"
                initial={{ scale: 0 }} animate={{ scale: 1 }} exit={{ scale: 0 }} transition={{ type: 'spring', bounce: 0.55, visualDuration: 0.3, delay: 0.1 }}>
                <Check className="h-3 w-3" strokeWidth={3} />
              </motion.span>
            )}
            {state === 'denied' && (
              <motion.span key="no" className="absolute -right-1.5 -top-1.5 grid h-[18px] w-[18px] place-items-center rounded-full bg-deny text-white"
                initial={{ scale: 0, rotate: -90 }} animate={{ scale: 1, rotate: 0 }} transition={{ type: 'spring', bounce: 0.5, visualDuration: 0.35 }}>
                <X className="h-3 w-3" strokeWidth={3} />
              </motion.span>
            )}
          </AnimatePresence>
        </motion.div>
        <div className={`mt-2 text-[12.5px] font-medium transition-colors duration-500 ${state === 'idle' || state === 'skipped' ? 'text-white/35' : 'text-white'}`}>{n.label}</div>
        <AnimatePresence mode="wait">
          {note && (
            <motion.div key={note} initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 4 }} transition={{ duration: 0.25 }}
              className={`mt-0.5 whitespace-nowrap text-[11px] ${state === 'waiting' || state === 'active' || note === 'Injection flagged' ? 'text-ember' : state === 'denied' ? 'text-[#ff8a8d]' : ice ? 'text-ice' : 'text-white/45'}`}>
              {note}
            </motion.div>
          )}
        </AnimatePresence>
      </motion.div>
    </div>
  )
}
