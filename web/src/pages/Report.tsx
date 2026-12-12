import { useEffect, useState } from 'react'
import { motion } from 'motion/react'
import { Check, Clock, Copy, FileText, Printer, ScrollText, Sparkles, Wrench, X } from 'lucide-react'
import { api, money } from '../api'
import { ACTION_LABEL, Button, Card, Chip, Tile } from '../ui'
import { go } from '../App'
import { EASE_OUT, Words } from '../fx'

function describe(d: any) {
  const p = d.params ?? {}
  if (d.action === 'issue_refund') return `${money(p.amount)} on invoice ${p.invoice_id}`
  if (d.action === 'restore_access') return `Workspace ${p.workspace_id}`
  if (d.action === 'escalate') return `Sent to ${p.queue}`
  if (d.action === 'create_incident') return `${d.result?.ref ?? ''}, severity ${p.severity ?? ''}`
  if (d.action === 'send_reply') return `By ${p.channel ?? 'email'}, every claim cited`
  return ''
}

export default function Report({ caseId }: { caseId: string | null }) {
  const [data, setData] = useState<any>(null)
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!caseId) return
    const f = () => api.case(caseId).then(setData)
    f()
    const t = setInterval(f, 2500)
    return () => clearInterval(t)
  }, [caseId])

  const r = data?.report
  if (!caseId || !r) {
    return (
      <Card className="grid place-items-center py-24 text-center">
        <FileText className="h-9 w-9 text-neutral-300" />
        <p className="mt-3 text-[15px] text-neutral-600">{caseId ? 'The report is written the moment the case finishes.' : 'Pick a finished case from the inbox to read its report.'}</p>
        <Button className="mt-5" onClick={() => go(caseId ? `/case/${caseId}` : '/inbox')}>{caseId ? 'Watch the case' : 'Open the inbox'}</Button>
      </Card>
    )
  }

  const m = r.metrics
  const resolved = r.outcome === 'resolved'
  const savedMin = Math.max(0, m.human_baseline_min - m.duration_s / 60)
  const blocked = [...r.pending, ...r.rejected]

  return (
    <div className="mx-auto max-w-[1180px]">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 px-1">
        <p className="text-[14px] text-neutral-500">Case report for {r.ticket_id}, written so a manager can act on it in under two minutes</p>
        <div className="flex gap-2">
          <Button variant="line" size="sm" onClick={() => go(`/case/${r.case_id}`)}><Sparkles className="h-4 w-4" />Replay the run</Button>
          <Button variant="line" size="sm" onClick={() => go(`/audit/${r.ticket_id}`)}><ScrollText className="h-4 w-4" />Audit trail</Button>
          <Button variant="line" size="sm" onClick={() => window.print()}><Printer className="h-4 w-4" />Print</Button>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[1.45fr_1fr]">
        <motion.section initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="card-ink p-8">
          <div className="flex flex-wrap items-center gap-2">
            <Chip tone={resolved ? 'go' : 'dark'} className={resolved ? '!bg-white !text-ink' : ''}>{resolved ? <Check className="h-3.5 w-3.5" /> : null}{resolved ? 'Resolved' : 'Handed to a specialist'}</Chip>
            <Chip tone="dark">Risk {r.risk}</Chip>
            <Chip tone="dark">{r.customer}, {r.tier}</Chip>
          </div>
          <h2 className="mt-6 text-[34px] font-semibold leading-[1.08] tracking-[-0.035em]"><Words text={r.headline} delay={0.15} /></h2>
          <motion.p className="mt-4 max-w-[62ch] text-[15.5px] leading-relaxed text-white/65" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.5 + r.headline.split(' ').length * 0.045, duration: 0.6, ease: EASE_OUT }}>{r.tldr}</motion.p>
          {r.risk_reason && <p className="mt-3 text-[13px] text-white/40">Risk note: {r.risk_reason}</p>}
          <div className="mt-8 grid grid-cols-2 gap-2.5 md:grid-cols-4">
            <Tile icon={Clock} value={`${m.duration_s}s`} label="To resolve" active />
            <Tile value={`${savedMin.toFixed(0)}m`} label={`Saved vs ${m.human_baseline_min} min by hand`} />
            <Tile icon={Wrench} value={m.tool_calls} label={`Tool calls, ${m.model_calls} model`} />
            <Tile value={`$${m.cost_usd.toFixed(3)}`} label={`${m.tokens.toLocaleString()} tokens`} />
          </div>
        </motion.section>

        <div className="grid gap-4">
          <Card title="Done">
            <ul className="space-y-2 px-4 pb-5 pt-3">
              {r.done.map((d: any, i: number) => (
                <motion.li key={i} className="flex items-start gap-3 rounded-2xl bg-soft px-4 py-3"
                  initial={{ opacity: 0, x: 16 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.6 + i * 0.12, duration: 0.5, ease: EASE_OUT }}>
                  <motion.span className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full bg-ink text-white"
                    initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ delay: 0.75 + i * 0.12, type: 'spring', bounce: 0.55, visualDuration: 0.35 }}><Check className="h-3.5 w-3.5" /></motion.span>
                  <div>
                    <div className="text-[14px] font-medium">{ACTION_LABEL[d.action] ?? d.action}</div>
                    <div className="text-[12.5px] text-neutral-500">{describe(d)}. {d.by && !String(d.by).startsWith('policy') ? `Approved by ${d.by}.` : 'Allowed by policy.'}</div>
                  </div>
                </motion.li>
              ))}
              {r.done.length === 0 && <li className="px-2 text-[13.5px] text-neutral-500">No account changes were made.</li>}
            </ul>
          </Card>
          <Card title="Blocked or waiting">
            <ul className="space-y-2 px-4 pb-5 pt-3">
              {blocked.map((p: any, i: number) => (
                <li key={'p' + i} className="flex items-start gap-3 rounded-2xl bg-ember/10 px-4 py-3">
                  <Clock className="mt-0.5 h-5 w-5 shrink-0 text-[#a8480f]" />
                  <div className="text-[14px] font-medium">{ACTION_LABEL[p.action] ?? p.action}<div className="text-[12.5px] font-normal text-neutral-500">{p.status === 'rejected' ? 'Rejected by the approver' : 'Still waiting for approval'}</div></div>
                </li>
              ))}
              {r.denied.map((d: any, i: number) => (
                <li key={'d' + i} className="flex items-start gap-3 rounded-2xl bg-deny/[.07] px-4 py-3">
                  <span className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full bg-deny text-white"><X className="h-3.5 w-3.5" /></span>
                  <div>
                    <div className="text-[14px] font-medium">{ACTION_LABEL[d.action] ?? d.action}, denied by policy</div>
                    <div className="mt-0.5 text-[12.5px] leading-snug text-neutral-600">{(d.reasons ?? []).map((x: string) => x.replace(/^[A-Z]+-\d+:\s*/, '')).join(' ')}</div>
                    <div className="mt-1.5 flex gap-1.5">{(d.rules ?? []).map((x: string) => <Chip key={x} tone="line">Rule {x}</Chip>)}</div>
                  </div>
                </li>
              ))}
              {blocked.length + r.denied.length === 0 && <li className="px-2 text-[13.5px] text-neutral-500">Nothing was blocked. Every action passed policy.</li>}
            </ul>
          </Card>
        </div>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-[1.45fr_1fr]">
        <Card title="Reply sent to the customer" right={
          <button onClick={() => { navigator.clipboard.writeText(r.customer_reply); setCopied(true) }}
            className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[13px] text-neutral-500 hover:bg-soft hover:text-ink"><Copy className="h-3.5 w-3.5" />{copied ? 'Copied' : 'Copy'}</button>}>
          <div className="whitespace-pre-wrap px-6 pb-6 pt-3 text-[14.5px] leading-[1.7] text-neutral-700">
            {r.customer_reply.split(/(\[KB-\d+#\d+\])/).map((part: string, i: number) =>
              /^\[KB-/.test(part) ? <span key={i} className="mono mx-0.5 rounded-md bg-ink px-1.5 py-0.5 text-[11px] text-white">{part.slice(1, -1)}</span> : part)}
          </div>
        </Card>
        <div className="grid gap-4">
          <Card title="Next steps">
            <ol className="space-y-3 px-6 pb-6 pt-3">
              {r.next_steps.map((s: string, i: number) => (
                <li key={i} className="flex gap-3 text-[14px] text-neutral-700">
                  <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-ink text-[12px] font-semibold text-white">{i + 1}</span>{s}
                </li>
              ))}
            </ol>
          </Card>
          <Card title="Sources the reply cites">
            <div className="flex flex-wrap gap-2 px-6 pb-6 pt-3">
              {r.evidence.map((e: any) => (
                <span key={e.chunk_id} className="inline-flex items-center gap-2 rounded-full bg-soft py-1 pl-1 pr-3 text-[12.5px] capitalize text-neutral-700">
                  <span className="mono rounded-full bg-ink px-2 py-0.5 text-[10.5px] normal-case text-white">{e.chunk_id}</span>
                  {e.path.replace(/^KB-\d+-/, '').replace('.md', '').replace(/-/g, ' ')}
                </span>
              ))}
            </div>
          </Card>
        </div>
      </div>
    </div>
  )
}
