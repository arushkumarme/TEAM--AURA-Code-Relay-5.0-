import { useEffect, useState } from 'react'
import { Link2, Lock, ShieldCheck, ShieldX } from 'lucide-react'
import { api } from '../api'
import { Card, Chip } from '../ui'

const TYPE: Record<string, { label: string; tone: string }> = {
  received: { label: 'Received', tone: 'line' }, tool_call: { label: 'Tool call', tone: 'plain' }, context_fetched: { label: 'Context', tone: 'plain' },
  classified: { label: 'Triage', tone: 'plain' }, retried: { label: 'Recovered', tone: 'ember' }, grounding_checked: { label: 'Verified', tone: 'plain' },
  retrieved: { label: 'Retrieved', tone: 'plain' }, proposed: { label: 'Proposed', tone: 'plain' }, policy_decided: { label: 'Policy', tone: 'ink' },
  approval_requested: { label: 'Approval asked', tone: 'ember' }, approved: { label: 'Approved', tone: 'go' }, rejected: { label: 'Rejected', tone: 'deny' },
  executed: { label: 'Executed', tone: 'ink' }, blocked: { label: 'Blocked', tone: 'deny' }, escalated: { label: 'Escalated', tone: 'plain' },
  memory_saved: { label: 'Memory', tone: 'plain' }, reported: { label: 'Report', tone: 'ink' },
}

export default function Audit({ initialTicket }: { initialTicket?: string }) {
  const [ticket, setTicket] = useState<string | undefined>(initialTicket)
  const [d, setD] = useState<any>(null)
  useEffect(() => { api.audit(ticket).then(setD) }, [ticket])
  useEffect(() => { if (!ticket && d?.tickets?.length) setTicket(d.tickets[d.tickets.length - 1]) }, [d, ticket])
  const chain = d?.chain

  return (
    <>
      <div className="mb-5 grid gap-4 xl:grid-cols-[1.4fr_1fr]">
        <div className="px-1">
          <h2 className="text-[19px] font-semibold tracking-tight">Every step, on the record</h2>
          <p className="mt-1 max-w-2xl text-[14px] text-neutral-500">Entries can only be added. The database refuses edits and deletes, and each entry carries the fingerprint of the one before it, so tampering breaks the chain.</p>
          <div className="mt-4 flex flex-wrap gap-2">
            {(d?.tickets ?? []).map((t: string) => (
              <button key={t} onClick={() => setTicket(t)}
                className={`h-9 rounded-full px-4 text-[13px] font-medium transition ${t === ticket ? 'bg-ink text-white' : 'bg-white text-neutral-600 hover:bg-neutral-50'}`}>{t}</button>
            ))}
          </div>
        </div>
        {chain && (
          <section className={`${chain.ok ? 'card-ink' : 'card'} flex items-center gap-5 p-6`}>
            <span className={`grid h-14 w-14 shrink-0 place-items-center rounded-full ${chain.ok ? 'bg-white text-ink' : 'bg-deny text-white'}`}>
              {chain.ok ? <ShieldCheck className="h-6 w-6" /> : <ShieldX className="h-6 w-6" />}
            </span>
            <div>
              <div className="text-[17px] font-semibold">{chain.ok ? 'Chain intact' : `Chain broken at entry ${chain.broken_at}`}</div>
              <p className={`mt-0.5 text-[13.5px] ${chain.ok ? 'text-white/55' : 'text-neutral-500'}`}>{chain.events} entries for {ticket} checked just now{chain.head ? `, head ${chain.head}` : ''}</p>
            </div>
          </section>
        )}
      </div>

      <Card className="overflow-hidden">
        <div className="grid grid-cols-[56px_88px_130px_150px_1fr_120px] gap-4 border-b border-line px-6 py-3 text-[12.5px] font-medium text-neutral-400">
          <span>#</span><span>Time</span><span>Event</span><span>By</span><span>Detail</span><span className="text-right">Fingerprint</span>
        </div>
        <div className="divide-y divide-line">
          {(d?.events ?? []).map((e: any) => {
            const ty = TYPE[e.type] ?? { label: e.type.replace(/_/g, ' '), tone: 'plain' }
            return (
              <div key={e.seq} className="grid grid-cols-[56px_88px_130px_150px_1fr_120px] items-center gap-4 px-6 py-3 text-[13.5px] transition hover:bg-soft/60">
                <span className="num text-neutral-400">{e.seq}</span>
                <span className="num text-neutral-500">{e.ts.slice(11, 19)}</span>
                <span><Chip tone={ty.tone}>{ty.label}</Chip></span>
                <span className="truncate capitalize text-neutral-700">{e.actor}</span>
                <span className="truncate text-neutral-500" title={JSON.stringify(e.payload)}>{summary(e)}</span>
                <span className="mono flex items-center justify-end gap-1.5 text-[11.5px] text-neutral-400" title={`previous ${e.prev_hash}\nthis ${e.hash}`}>
                  <Link2 className="h-3 w-3" />{e.hash.slice(0, 8)}
                </span>
              </div>
            )
          })}
          {!d?.events?.length && <div className="py-16 text-center text-[14px] text-neutral-500"><Lock className="mx-auto mb-3 h-6 w-6 text-neutral-300" />Run a ticket and its steps are recorded here.</div>}
        </div>
      </Card>
    </>
  )
}

function summary(e: any) {
  const p = e.payload ?? {}
  if (p.title) return p.title + (p.detail ? `. ${p.detail}` : '')
  return Object.entries(p).slice(0, 3).map(([k, v]) => `${k} ${typeof v === 'object' ? JSON.stringify(v) : v}`).join(', ')
}
