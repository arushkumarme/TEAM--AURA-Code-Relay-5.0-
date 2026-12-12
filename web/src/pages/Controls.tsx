import { useEffect, useState } from 'react'
import { Brain, Code2, Layers, Plug, RotateCcw, ShieldCheck, Workflow } from 'lucide-react'
import { api } from '../api'
import { Button, Card, Chip } from '../ui'
import { SectionTitle, go } from '../App'

const CAPS = [
  { icon: ShieldCheck, name: 'Tool approval', how: 'Refunds are gated in the TrueForge agent and by our policy engine. The run waits until a person with the right role decides.' },
  { icon: Workflow, name: 'Sub-agents', how: 'Triage, Billing investigator, Knowledge and Report writer each work with their own prompt and tools.' },
  { icon: Brain, name: 'Memory', how: 'Past case outcomes are recalled at the start and saved at the end. A $20 credit from 44 days ago changes who must approve.' },
  { icon: Layers, name: 'Context engineering', how: 'Large results arrive as a summary and a handle, 84 KB down to 1.9 KB. Only cited passages enter the prompt.' },
  { icon: Plug, name: 'MCP tools and skills', how: '16 typed tools on the nimbus-ops MCP server, plus three skills for duplicate charges, refund policy and reports.' },
  { icon: Code2, name: 'Sandboxed code', how: 'The duplicate-charge script runs isolated, with no network, no secrets and a 10 second limit.' },
]

const MODES = [
  { v: null, label: 'Healthy', d: 'Every call succeeds.' },
  { v: 'flaky', label: 'Flaky', d: 'The first call per case fails with a 503. The agent retries and recovers.' },
  { v: 'down', label: 'Down', d: 'Every call fails. The circuit opens and the case goes to a person.' },
]

export default function Controls({ health }: { health: any }) {
  const [pol, setPol] = useState<any>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => { api.policy().then(setPol) }, [])
  const chaos = health?.chaos?.billing ?? null

  return (
    <>
      <div className="grid gap-4 xl:grid-cols-[1fr_1.6fr]">
        <div className="space-y-4">
          <section className="card-ink p-6">
            <h2 className="text-[17px] font-semibold">Billing API behaviour</h2>
            <p className="mt-1 text-[13.5px] text-white/55">Break the billing system on purpose and watch the agent cope.</p>
            <div className="mt-5 space-y-2">
              {MODES.map(o => (
                <button key={String(o.v)} onClick={() => api.chaos(o.v)} aria-pressed={chaos === o.v}
                  className={`flex w-full items-start gap-3 rounded-2xl p-4 text-left transition ${chaos === o.v ? 'bg-white text-ink' : 'bg-white/[.07] text-white hover:bg-white/[.11]'}`}>
                  <span className={`mt-1 h-3 w-3 shrink-0 rounded-full ring-2 ${chaos === o.v ? 'bg-ink ring-ink' : 'ring-white/40'}`} />
                  <div>
                    <div className="text-[14.5px] font-semibold">{o.label}</div>
                    <div className={`text-[13px] ${chaos === o.v ? 'text-neutral-500' : 'text-white/50'}`}>{o.d}</div>
                  </div>
                </button>
              ))}
            </div>
          </section>
          <Card className="p-6">
            <h2 className="text-[17px] font-semibold tracking-tight">Start the demo over</h2>
            <p className="mt-1 text-[13.5px] text-neutral-500">Rebuilds the synthetic customers, invoices and tickets. Runs, approvals and the audit trail are cleared.</p>
            <Button className="mt-4" variant="line" disabled={busy} onClick={async () => { setBusy(true); await api.reset(); setBusy(false); go('/inbox') }}>
              <RotateCcw className="h-4 w-4" />{busy ? 'Resetting' : 'Reset demo data'}
            </Button>
          </Card>
        </div>

        <Card className="min-w-0" title="Policy rules" right={pol && <Chip tone={pol.sync?.in_sync ? 'ink' : 'deny'}>{pol.sync?.in_sync ? 'Matches the refund policy article' : 'Out of sync with the article'}</Chip>}>
          <p className="px-6 pt-1 text-[13.5px] text-neutral-500">The model only proposes. These rules decide, from <span className="mono text-[12.5px]">policy/rules.yaml</span>.</p>
          <pre className="mono scroll-thin m-4 max-h-[470px] overflow-auto rounded-2xl bg-graphite p-5 text-[12px] leading-relaxed text-white/80">{pol?.yaml}</pre>
        </Card>
      </div>

      <SectionTitle>TrueForge capabilities in use</SectionTitle>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {CAPS.map(c => (
          <Card key={c.name} className="p-6">
            <span className="grid h-10 w-10 place-items-center rounded-full bg-ink text-white"><c.icon className="h-[18px] w-[18px]" /></span>
            <h3 className="mt-4 text-[16px] font-semibold tracking-tight">{c.name}</h3>
            <p className="mt-1.5 text-[13.5px] leading-relaxed text-neutral-500">{c.how}</p>
          </Card>
        ))}
      </div>
    </>
  )
}
