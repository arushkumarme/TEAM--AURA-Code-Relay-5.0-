import { useEffect, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { Check, ShieldCheck, X } from 'lucide-react'
import { api, ago, money, type Approval } from '../api'
import { ACTION_LABEL, Button, Card, Chip, ROLE_LABEL } from '../ui'
import { SectionTitle, go } from '../App'
import { APPROVERS } from './LiveCase'
import { Count, Stamp } from '../fx'

export default function Approvals() {
  const [pending, setPending] = useState<Approval[]>([])
  const [history, setHistory] = useState<Approval[]>([])
  const load = async () => {
    setPending(await api.approvals('pending'))
    setHistory((await api.approvals('all')).filter(a => a.status !== 'pending').slice(0, 8))
  }
  useEffect(() => { load(); const t = setInterval(load, 2000); return () => clearInterval(t) }, [])

  return (
    <>
      <div className="mb-5 px-1">
        <h2 className="text-[19px] font-semibold tracking-tight">Waiting for your decision</h2>
        <p className="mt-1 max-w-2xl text-[14px] text-neutral-500">Anything that moves money or can't be undone stops here. Each request shows the proof, the rule that stopped it and the exact change that will run.</p>
      </div>

      {pending.length === 0 && (
        <Card className="grid place-items-center py-20 text-center">
          <span className="grid h-14 w-14 place-items-center rounded-full bg-ink text-white"><ShieldCheck className="h-6 w-6" /></span>
          <p className="mt-4 text-[16px] font-medium">Nothing needs you right now</p>
          <p className="mt-1 text-[13.5px] text-neutral-500">Run the Brightline Studio ticket from the inbox to see a refund request arrive.</p>
          <Button className="mt-5" variant="line" onClick={() => go('/inbox')}>Open the inbox</Button>
        </Card>
      )}

      <div className="space-y-4">
        <AnimatePresence>{pending.map(a => <Request key={a.id} a={a} onDone={load} />)}</AnimatePresence>
      </div>

      {history.length > 0 && (
        <>
          <SectionTitle>Recent decisions</SectionTitle>
          <Card className="divide-y divide-line overflow-hidden">
            {history.map(a => (
              <div key={a.id} className="flex items-center gap-4 px-6 py-3.5 text-[14px]">
                <span className={`grid h-8 w-8 place-items-center rounded-full ${a.status === 'approved' ? 'bg-ink text-white' : 'bg-deny/10 text-deny'}`}>
                  {a.status === 'approved' ? <Check className="h-4 w-4" /> : <X className="h-4 w-4" />}
                </span>
                <span className="font-medium">{ACTION_LABEL[a.action] ?? a.action}{a.params?.amount ? `, ${money(a.params.amount)}` : ''}</span>
                <span className="text-neutral-500">{a.customer?.name}, {a.ticket_id}</span>
                <span className="ml-auto text-neutral-500">{a.status === 'approved' ? 'Approved' : 'Rejected'} by {a.decided_by}</span>
              </div>
            ))}
          </Card>
        </>
      )}
    </>
  )
}

function Request({ a, onDone }: { a: Approval; onDone: () => void }) {
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  const dup = a.findings?.duplicates?.[0]
  const approver = APPROVERS[a.role] ?? 'Support agent'
  const [choice, setChoice] = useState<string | null>(null)
  const decide = async (d: string) => {
    setBusy(true); setChoice(d)
    await Promise.all([api.decide(a.id, d, approver, note), new Promise(r => setTimeout(r, 1700))])
    onDone()
  }

  return (
    <motion.div layout initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, scale: 0.96, filter: 'blur(8px)', transition: { duration: 0.35 } }}
      className="grid gap-4 xl:grid-cols-[1fr_1.25fr]">
      <section className="card-ink relative flex flex-col overflow-hidden p-7">
        <AnimatePresence>
          {choice && <Stamp ok={choice === 'approved'} title={choice === 'approved' ? 'Approved' : 'Rejected'}
            detail={choice === 'approved' ? `${approver.split(' (')[0]} signed off. The agent is carrying on.` : 'Nothing will change. The agent hands it to a person.'} />}
        </AnimatePresence>
        <div className="flex items-center gap-2 text-[13px] text-ember"><span className="h-2 w-2 rounded-full bg-ember breathe" />Agent paused {ago(a.requested)}</div>
        <h3 className="mt-3 text-[30px] font-semibold leading-[1.1] tracking-[-0.03em]">{ACTION_LABEL[a.action] ?? a.action}</h3>
        {a.params?.amount && <Count className="num mt-4 block text-[56px] font-semibold leading-none" value={money(a.params.amount)} />}
        <p className="mt-3 text-[14px] text-white/55">{a.customer?.name}, {a.customer?.contact}. {a.ticket?.tier} plan, ticket {a.ticket_id}.</p>
        <input value={note} onChange={e => setNote(e.target.value)} placeholder="Add a note for the record (optional)"
          className="mt-6 w-full rounded-full bg-white/[.08] px-5 py-3 text-[14px] text-white placeholder:text-white/35 outline-none ring-1 ring-transparent focus:ring-white/25" />
        <div className="mt-4 flex flex-wrap gap-2.5">
          <Button variant="white" size="lg" disabled={busy} onClick={() => decide('approved')}><Check className="h-4 w-4" />Approve as {approver.split(' (')[0]}</Button>
          <Button variant="onink" size="lg" disabled={busy} onClick={() => decide('rejected')}>Reject</Button>
          <Button variant="onink" size="lg" className="ml-auto" onClick={() => go(`/case/${a.case_id}`)}>Watch the case</Button>
        </div>
      </section>

      <Card className="p-6">
        <div className="grid gap-3 md:grid-cols-2">
          <Block title="Proof">
            {dup ? (
              <>
                <p>Two successful captures of {money(dup.amount)} on invoice {dup.invoice_id}, {dup.gap_minutes} minutes apart.</p>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {Object.entries(dup.checks).map(([k, v]) => <Chip key={k} tone={v ? 'ink' : 'deny'}>{v ? <Check className="h-3 w-3" /> : <X className="h-3 w-3" />}{k.replace(/_/g, ' ')}</Chip>)}
                </div>
              </>
            ) : <p>{a.evidence?.join(', ')}</p>}
          </Block>
          <Block title={`Why a ${(ROLE_LABEL[a.role] ?? a.role).toLowerCase()} must decide`}>
            {a.reasons.map(r => <p key={r} className="mb-1.5">{r.replace(/^[A-Z]+-\d+:\s*/, '')}</p>)}
            <div className="mt-2 flex flex-wrap gap-1.5">{a.reasons.map(r => r.match(/^[A-Z]+-\d+/)?.[0]).filter(Boolean).map(id => <Chip key={id} tone="line">Rule {id}</Chip>)}</div>
          </Block>
          <Block title="What we know about this customer">
            {(a.memories ?? []).length ? a.memories.map((m: any) => <p key={m.id} className="mb-1.5">{m.text}</p>) : <p className="text-neutral-400">No earlier cases on record.</p>}
          </Block>
          <Block title="The exact change">
            <p className="mono break-all text-[12px] leading-relaxed text-neutral-700">{a.action}({Object.entries(a.params).map(([k, v]) => `${k}=${JSON.stringify(v)}`).join(', ')})</p>
            <p className="mt-2 text-[12px] text-neutral-400">Locked by hash {a.payload_hash.slice(0, 12)}. If anything changes, the policy check runs again.</p>
          </Block>
        </div>
      </Card>
    </motion.div>
  )
}

function Block({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-2xl bg-soft p-4 text-[13.5px] leading-relaxed text-neutral-700">
      <div className="mb-2 text-[13px] font-semibold text-ink">{title}</div>
      {children}
    </div>
  )
}
