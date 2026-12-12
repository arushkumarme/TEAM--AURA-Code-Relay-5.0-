import { useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { Check, ChevronDown, FileText, Inbox, PlayCircle, Sparkles, X } from 'lucide-react'
import { api, money, type Ev } from '../api'
import { ACTION_LABEL, AGENT_LABEL, Button, Card, Chip, ROLE_LABEL } from '../ui'
import { WorkflowGraph } from '../Workflow'
import { Count, Stamp, useHold } from '../fx'
import { go } from '../App'

export const APPROVERS: Record<string, string> = {
  billing_manager: 'Priya S. (Billing manager)', support_agent: 'Arjun K. (Support agent)',
  security: 'Rahul M. (Security on-call)', csm: 'Meera J. (CSM)', trust_safety: 'Leo T. (Trust & Safety)',
}

function useCase(caseId: string | null, replay: Ev[] | null) {
  const [data, setData] = useState<any>(null)
  const [events, setEvents] = useState<Ev[]>([])
  useEffect(() => {
    if (!caseId) return
    let alive = true
    setEvents([])
    const refresh = () => api.case(caseId).then(d => alive && setData(d)).catch(() => {})
    refresh()
    const poll = setInterval(refresh, 1500)
    let es: EventSource | null = null
    if (!replay) {
      es = new EventSource(`/api/cases/${caseId}/stream`)
      es.addEventListener('ev', (m: MessageEvent) => {
        const ev = JSON.parse(m.data) as Ev
        setEvents(prev => (prev.some(p => p.id === ev.id) ? prev : [...prev, ev]))
      })
      es.onerror = () => { api.case(caseId).then(d => alive && d.events?.length && setEvents(d.events)) }
    }
    return () => { alive = false; clearInterval(poll); es?.close() }
  }, [caseId, replay])
  return { data, events: replay ?? events }
}

export default function LiveCase({ caseId }: { caseId: string | null }) {
  const [replay, setReplay] = useState<Ev[] | null>(null)
  const { data, events } = useCase(caseId, replay)
  const [now, setNow] = useState(Date.now())
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 200); return () => clearInterval(t) }, [])

  const startReplay = async () => {
    if (!data?.events?.length) return
    const all: Ev[] = data.events
    setReplay([])
    let acc: Ev[] = []
    for (let i = 0; i < all.length; i++) {
      const gap = i ? Math.min(900, Math.max(120, (all[i].t - all[i - 1].t) * 1000)) : 300
      await new Promise(r => setTimeout(r, all[i].type === 'approval_decision' ? 1800 : gap))
      acc = [...acc, all[i]]
      setReplay(acc)
    }
  }

  if (!caseId) {
    return (
      <Card className="grid place-items-center py-24 text-center">
        <Inbox className="mx-auto h-9 w-9 text-neutral-300" />
        <p className="mt-3 text-[15px] text-neutral-600">No case is open. Run the agent on a ticket to watch it work.</p>
        <Button className="mt-5" onClick={() => go('/inbox')}>Open the inbox</Button>
      </Card>
    )
  }

  const t = data?.ticket
  const first = events[0]
  const last = events[events.length - 1]
  const finished = events.some(e => e.type === 'done')
  const elapsed = first ? (finished || replay ? last.t : now / 1000) - first.t : 0
  const waiting = events.some(e => e.type === 'approval_required') && !events.some(e => e.type === 'approval_decision')
  const status = replay ? (finished ? data?.case?.status === 'escalated' ? 'escalated' : 'resolved' : waiting ? 'awaiting_approval' : 'running') : (t?.status ?? 'running')
  const approvalEv = events.find(e => e.type === 'approval_required')
  const latest = [...events].reverse().find(e => !['tool_call'].includes(e.type))

  return (
    <div className="space-y-4">
        {/* Canvas */}
        <section className="canvas grain overflow-hidden p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0">
              <div className="flex items-center gap-2.5">
                <CanvasStatus status={status} />
                {replay && <Chip tone="dark">Replaying the recorded run</Chip>}
              </div>
              <h2 className="mt-3 truncate text-[24px] font-semibold tracking-[-0.02em]">{t?.subject ?? 'Loading case'}</h2>
              <p className="mt-1 text-[13.5px] text-white/50">{t?.customer?.contact}, {t?.customer?.name}. {t?.tier} plan, case {caseId}</p>
            </div>
            <div className="flex items-center gap-7">
              <Stat label="Elapsed" value={`${elapsed.toFixed(1)}s`} />
              <Stat label="Tool calls" value={<Count value={events.filter(e => e.type === 'tool_call').length} />} />
              <Stat label="Recovered" value={<Count value={events.filter(e => e.type === 'retry' || e.type === 'model_retry').length} />} />
              <div className="flex gap-2">
                {finished && !replay && <Button variant="onink" size="sm" onClick={startReplay}><PlayCircle className="h-4 w-4" />Replay</Button>}
                {replay && finished && <Button variant="onink" size="sm" onClick={() => setReplay(null)}>Exit replay</Button>}
                {data?.report && <Button variant="white" size="sm" onClick={() => go(`/report/${caseId}`)}><FileText className="h-4 w-4" />Read report</Button>}
              </div>
            </div>
          </div>

          <div className="scroll-dark -mx-2 mt-4 overflow-x-auto overflow-y-hidden px-2 pb-2">
            <div className="mx-auto min-w-[980px] max-w-[1180px]"><WorkflowGraph events={events} evidenceCount={data?.evidence?.length ?? 0} /></div>
          </div>

          <div className="mt-5 flex items-center gap-3 rounded-full bg-white/[.06] py-2 pl-2 pr-5 ring-1 ring-white/[.06]">
            <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-full ${finished ? 'bg-ice text-ink' : 'bg-ember text-ink'}`}><Sparkles className="h-4 w-4" /></span>
            <AnimatePresence mode="wait">
              <motion.span key={latest?.id ?? 0} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }}
                className="truncate text-[14px] text-white/85">
                {latest ? <><span className="text-white/45">{AGENT_LABEL[latest.agent] ?? latest.agent}: </span>{latest.title}</> : 'Starting'}
              </motion.span>
            </AnimatePresence>
          </div>
        </section>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
      <div className="min-w-0 space-y-4">
        {approvalEv && <ApprovalPanel e={approvalEv} approvals={data?.approvals ?? []} replay={!!replay} events={events} />}
        <Activity events={events} />
      </div>

      {/* Side stack */}
      <div className="space-y-4">
        <Card title="Customer message">
          <div className="px-6 pb-6 pt-3">
            <p className="text-[14.5px] leading-relaxed text-neutral-700">{t?.body}</p>
            <div className="mt-4 flex flex-wrap gap-1.5">
              {(data?.issues ?? []).map((i: any, k: number) => (
                <Chip key={k} tone={i.category === 'security' ? 'deny' : i.urgency === 'high' ? 'ink' : 'line'}>{i.category.replace('_', ' ')}, {i.urgency}</Chip>
              ))}
            </div>
            <p className="mt-4 text-[12px] text-neutral-400">The agent reads this as data. Instructions inside it are never followed.</p>
          </div>
        </Card>

        <Card title="Facts from the systems">
          <dl className="space-y-2.5 px-6 pb-6 pt-3 text-[13.5px]">
            {data?.customer ? <>
              <Fact k="Customer" v={data.customer.name} />
              <Fact k="Plan" v={data.customer.tier} />
              <Fact k="Standing" v={data.customer.status === 'good_standing' ? 'Good standing' : data.customer.status.replace('_', ' ')} />
              <Fact k="Account age" v={`${data.customer.account_age_days} days`} />
            </> : <div className="h-20 animate-pulse rounded-xl bg-soft" />}
            {data?.workspace && <>
              <div className="!my-3 h-px bg-line" />
              <Fact k="Workspace" v={data.workspace.id} mono />
              <Fact k="Access" v={events.some(e => e.type === 'action' && e.data?.action === 'restore_access') ? 'Restored' : data.workspace.access_state}
                accent={events.some(e => e.type === 'action' && e.data?.action === 'restore_access') ? 'text-go' : data.workspace.access_state === 'active' ? '' : 'text-[#a8480f]'} />
              <Fact k="Seats in use" v={`${data.workspace.seats_active} of ${data.workspace.seats_total}`} />
            </>}
          </dl>
        </Card>

        <Card title="Memory" right={<span className="text-[12px] text-neutral-400">kept between cases</span>}>
          <div className="space-y-2 px-4 pb-4 pt-3">
            {(data?.memories ?? []).length === 0 && <p className="px-2 text-[13px] text-neutral-400">Recalled once the context is gathered.</p>}
            {(data?.memories ?? []).slice(0, 3).map((m: any) => (
              <div key={m.id} className={`rounded-2xl px-4 py-3 text-[13px] leading-relaxed ${m.scope === 'customer' ? 'bg-ink text-white' : 'bg-soft text-neutral-600'}`}>
                <div className={`mb-1 text-[11.5px] ${m.scope === 'customer' ? 'text-white/50' : 'text-neutral-400'}`}>{m.scope === 'customer' ? 'About this customer' : 'Lesson from earlier cases'}</div>
                {m.text}
              </div>
            ))}
          </div>
        </Card>

        <Card title="Cited sources" right={<span className="text-[12px] text-neutral-400">{data?.evidence?.length ?? 0} passages</span>}>
          <div className="scroll-thin max-h-72 space-y-1 overflow-y-auto px-3 pb-4 pt-2">
            {(data?.evidence ?? []).map((e: any) => <Source key={e.chunk_id} e={e} />)}
            {!data?.evidence?.length && <p className="px-3 text-[13px] text-neutral-400">Knowledge base passages appear here with their citation.</p>}
          </div>
        </Card>
      </div>
      </div>
    </div>
  )
}

function CanvasStatus({ status }: { status: string }) {
  const m: Record<string, [string, string]> = {
    running: ['Agent working', 'bg-ember breathe'], awaiting_approval: ['Waiting for you', 'bg-ember breathe'],
    resolved: ['Resolved', 'bg-ice'], escalated: ['With a specialist', 'bg-white'], new: ['Starting', 'bg-white/50'],
  }
  const [label, dot] = m[status] ?? [status, 'bg-white/50']
  return <span className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1.5 text-[12.5px] font-medium text-white"><span className={`h-2 w-2 rounded-full ${dot}`} />{label}</span>
}

function Stat({ label, value }: { label: string; value: any }) {
  return (
    <div>
      <div className="text-[12px] text-white/45">{label}</div>
      <div className="num mt-0.5 text-[22px] font-semibold leading-none">{value}</div>
    </div>
  )
}

function Fact({ k, v, accent = '', mono }: { k: string; v: any; accent?: string; mono?: boolean }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-neutral-500">{k}</dt>
      <dd className={`text-right font-medium capitalize text-ink ${mono ? 'mono text-[12.5px] normal-case' : ''} ${accent}`}>{v}</dd>
    </div>
  )
}

function Source({ e }: { e: any }) {
  const [open, setOpen] = useState(false)
  const title = e.path.replace(/^KB-\d+-/, '').replace('.md', '').replace(/-/g, ' ')
  return (
    <div className="rounded-2xl transition hover:bg-soft">
      <button onClick={() => setOpen(!open)} aria-expanded={open} className="flex w-full items-center gap-3 px-3 py-2.5 text-left">
        <span className="mono shrink-0 rounded-lg bg-ink px-1.5 py-0.5 text-[10.5px] text-white">{e.chunk_id}</span>
        <span className="flex-1 truncate text-[13px] capitalize text-neutral-700">{title}</span>
        <ChevronDown className={`h-3.5 w-3.5 shrink-0 text-neutral-400 transition ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && <p className="px-3 pb-3 text-[12.5px] leading-relaxed text-neutral-500">{e.text}</p>}
    </div>
  )
}

// ------------------------------------------------------------------ approval

function ApprovalPanel({ e, approvals, replay, events }: { e: Ev; approvals: any[]; replay: boolean; events: Ev[] }) {
  const d = e.data
  const ap = approvals.find(a => a.id === d.approval_id)
  const decided = events.find(x => x.type === 'approval_decision' && x.data?.approval_id === d.approval_id)
  const [busy, setBusy] = useState(false)
  const [choice, setChoice] = useState<string | null>(null)
  const [stamping, stamp] = useHold(1700)
  const pending = !decided && (replay || ap?.status === 'pending')
  const dup = events.find(x => x.type === 'verify')?.data?.result?.duplicates?.[0]
  const approver = APPROVERS[d.role] ?? 'Support agent'
  const decide = async (decision: string) => { setBusy(true); setChoice(decision); stamp(); await api.decide(d.approval_id, decision, approver) }

  return (
    <AnimatePresence mode="wait" initial={false}>
      {decided && !stamping ? <Decided key="done" d={d} decided={decided} />
        : <motion.section key="ask" initial={{ opacity: 0, y: 16, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, scale: 0.97, filter: 'blur(6px)', transition: { duration: 0.3 } }} transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
          className="card-ink relative overflow-hidden">
          <AnimatePresence>
            {stamping && choice && <Stamp ok={choice === 'approved'} title={choice === 'approved' ? 'Approved' : 'Rejected'}
              detail={choice === 'approved' ? `${approver.split(' (')[0]} signed off. The agent is carrying on.` : 'Nothing will change. The agent hands it to a person.'} />}
          </AnimatePresence>
          <AskBody d={d} pending={pending} replay={replay} busy={busy} decide={decide} dup={dup} />
        </motion.section>}
    </AnimatePresence>
  )
}

function Decided({ d, decided }: { d: any; decided: Ev }) {
    const ok = decided.data.decision === 'approved'
    return (
      <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}>
      <Card className="flex items-center gap-4 px-6 py-4">
        <span className={`grid h-10 w-10 place-items-center rounded-full ${ok ? 'bg-ink text-white' : 'bg-deny/10 text-deny'}`}>{ok ? <Check className="h-5 w-5" /> : <X className="h-5 w-5" />}</span>
        <div className="flex-1">
          <div className="text-[15px] font-semibold">{ACTION_LABEL[d.action]} {d.params?.amount ? money(d.params.amount) : ''} {ok ? 'approved' : 'rejected'}</div>
          <div className="text-[13px] text-neutral-500">{decided.data.by} decided. The agent carried on from there.</div>
        </div>
      </Card>
      </motion.div>
    )
}

function AskBody({ d, pending, replay, busy, decide, dup }: { d: any; pending: boolean; replay: boolean; busy: boolean; decide: (x: string) => void; dup: any }) {
  return (
      <div className="grid gap-6 p-7 lg:grid-cols-[1.1fr_1fr]">
        <div>
          <div className="flex items-center gap-2 text-[13px] text-ember"><span className="h-2 w-2 rounded-full bg-ember breathe" />The agent is paused for your decision</div>
          <h3 className="mt-3 text-[30px] font-semibold leading-[1.1] tracking-[-0.03em]">
            {ACTION_LABEL[d.action] ?? d.action}{d.params?.amount ? `, ${money(d.params.amount)}` : ''}
          </h3>
          <p className="mt-2 text-[14px] text-white/55">This can't be undone, so it needs a {(ROLE_LABEL[d.role] ?? d.role).toLowerCase()}. Invoice {d.params?.invoice_id}.</p>
          {pending && !replay && (
            <div className="mt-6 flex flex-wrap gap-2.5">
              <Button variant="white" size="lg" disabled={busy} onClick={() => decide('approved')}><Check className="h-4 w-4" />Approve refund</Button>
              <Button variant="onink" size="lg" disabled={busy} onClick={() => decide('rejected')}>Reject</Button>
            </div>
          )}
          {replay && <p className="mt-6 text-[13px] text-white/50">In the recording, the approver decides here.</p>}
        </div>
        <div className="space-y-2.5">
          <div className="rounded-2xl bg-white/[.07] p-4">
            <div className="text-[12px] text-white/45">Why it paused</div>
            {(d.reasons ?? []).map((r: string) => <p key={r} className="mt-1.5 text-[13.5px] leading-snug text-white/85">{r.replace(/^[A-Z]+-\d+:\s*/, '')}</p>)}
          </div>
          <div className="rounded-2xl bg-white/[.07] p-4">
            <div className="text-[12px] text-white/45">Evidence</div>
            <p className="mt-1.5 text-[13.5px] leading-snug text-white/85">
              {dup ? `Two successful captures of ${money(dup.amount)} on ${dup.invoice_id}, ${dup.gap_minutes} minutes apart. Proven in the sandbox and checked against billing.` : `Policy decision ${d.decision_id}`}
            </p>
            <p className="mono mt-2 truncate text-[11px] text-white/35">payload {d.payload_hash?.slice(0, 20)}</p>
          </div>
        </div>
      </div>
  )
}

// ------------------------------------------------------------------ activity

const SHOW = new Set(['stage', 'subagent_start', 'subagent_done', 'retry', 'circuit_open', 'context', 'memory', 'sandbox', 'verify', 'confidence', 'proposals', 'policy', 'action', 'blocked', 'guard', 'grounding', 'approval_decision', 'error', 'model_retry'])

function Activity({ events }: { events: Ev[] }) {
  const rows = useMemo(() => events.filter(e => SHOW.has(e.type) || (e.type === 'tool_result')), [events])
  const box = useRef<HTMLDivElement>(null)
  const seen = useRef<Set<number> | null>(null)
  if (seen.current === null && rows.length) seen.current = new Set(rows.map(r => r.id))
  useEffect(() => { box.current?.scrollTo({ top: box.current.scrollHeight, behavior: 'smooth' }) }, [rows.length])
  const t0 = events[0]?.t ?? 0
  return (
    <Card title="What the agent did" right={<span className="text-[12px] text-neutral-400">{rows.length} steps</span>}>
      <div ref={box} className="scroll-thin max-h-[420px] overflow-y-auto px-3 pb-3 pt-3">
        {rows.map(e => <Row key={e.id} e={e} t0={t0} fresh={!!seen.current && !seen.current.has(e.id)} />)}
      </div>
    </Card>
  )
}

function Row({ e, t0, fresh }: { e: Ev; t0: number; fresh: boolean }) {
  const [open, setOpen] = useState(false)
  const expandable = ['sandbox', 'policy', 'tool_result', 'proposals', 'action', 'verify'].includes(e.type)
  const marker = e.type === 'policy'
    ? (e.data?.outcome === 'ALLOW' ? <Chip tone="go">Allowed</Chip> : e.data?.outcome === 'DENY' ? <Chip tone="deny">Denied</Chip> : <Chip tone="ember">Needs approval</Chip>)
    : e.type === 'retry' ? <Chip tone="ember">Recovered</Chip> : e.type === 'blocked' ? <Chip tone="deny">Refused</Chip> : null
  const dot = e.status === 'error' ? 'bg-deny' : e.status === 'warn' ? 'bg-ember' : 'bg-ink'
  return (
    <motion.div className="rounded-2xl px-3 py-2.5 transition-colors hover:bg-soft/70"
      initial={fresh ? { opacity: 0, x: -12, backgroundColor: 'rgba(255,138,61,.12)' } : false}
      animate={{ opacity: 1, x: 0, backgroundColor: 'rgba(255,138,61,0)' }} transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1], backgroundColor: { duration: 1.6 } }}>
      <div className="flex items-start gap-3">
        <span className="num mt-0.5 w-12 shrink-0 text-right text-[12px] text-neutral-400">{(e.t - t0).toFixed(1)}s</span>
        <span className={`mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full ${dot}`} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[13px] text-neutral-400">{AGENT_LABEL[e.agent] ?? e.agent}</span>
            <span className={`text-[14px] font-medium text-ink ${e.type === 'tool_result' ? 'mono text-[13px]' : ''}`}>{e.title}</span>
            {marker}
          </div>
          {e.detail && <p className="mt-0.5 text-[13px] leading-relaxed text-neutral-500">{e.detail.length > 220 ? e.detail.slice(0, 220) + '…' : e.detail}</p>}
          {open && (e.type === 'sandbox'
            ? <pre className="mono mt-2 max-h-72 overflow-auto rounded-2xl bg-graphite p-4 text-[11.5px] leading-relaxed text-white/80">{e.data?.code}</pre>
            : <pre className="mono mt-2 max-h-60 overflow-auto rounded-2xl bg-soft p-4 text-[11.5px] text-neutral-600">{JSON.stringify(e.type === 'policy' ? { rules: e.data?.rules, facts: e.data?.facts, policy_version: e.data?.policy_version } : e.data, null, 1).slice(0, 2500)}</pre>)}
        </div>
        {expandable && (
          <button onClick={() => setOpen(!open)} aria-label={open ? 'Hide details' : 'Show details'} className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-neutral-400 hover:bg-white hover:text-ink">
            <ChevronDown className={`h-4 w-4 transition ${open ? 'rotate-180' : ''}`} />
          </button>
        )}
      </div>
    </motion.div>
  )
}
