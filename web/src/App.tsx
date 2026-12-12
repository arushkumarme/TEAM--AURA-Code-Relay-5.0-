import { useEffect, useState } from 'react'
import { AnimatePresence, MotionConfig, motion } from 'motion/react'
import { Activity, BarChart3, Bell, FileText, Inbox as InboxIcon, Plus, ScrollText, ShieldCheck, SlidersHorizontal } from 'lucide-react'
import { api } from './api'
import { Button, IconButton } from './ui'
import Inbox, { NewTicket } from './pages/Inbox'
import LiveCase from './pages/LiveCase'
import Approvals from './pages/Approvals'
import Report from './pages/Report'
import Dashboard from './pages/Dashboard'
import Audit from './pages/Audit'
import Controls from './pages/Controls'
import { Boot, EASE_OUT } from './fx'

export function go(path: string) {
  window.location.hash = path
}

export function getEngine(health: any) {
  return localStorage.getItem('aura:engine') || health?.engine_default || 'direct'
}

function useRoute() {
  const [h, setH] = useState(window.location.hash.slice(1) || '/inbox')
  useEffect(() => {
    const f = () => setH(window.location.hash.slice(1) || '/inbox')
    window.addEventListener('hashchange', f)
    return () => window.removeEventListener('hashchange', f)
  }, [])
  return h.split('/').filter(Boolean)
}

const NAV = [
  { id: 'inbox', label: 'Inbox', icon: InboxIcon },
  { id: 'case', label: 'Live case', icon: Activity },
  { id: 'approvals', label: 'Approvals', icon: ShieldCheck },
  { id: 'report', label: 'Reports', icon: FileText },
  { id: 'dashboard', label: 'Dashboard', icon: BarChart3 },
  { id: 'audit', label: 'Audit trail', icon: ScrollText },
]

function greeting() {
  const h = new Date().getHours()
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'
}

export default function App() {
  const [page, arg] = useRoute()
  const [health, setHealth] = useState<any>(null)
  const [pending, setPending] = useState(0)
  const [engine, setEngineState] = useState<string | null>(localStorage.getItem('aura:engine'))
  const [newOpen, setNewOpen] = useState(false)
  const [lastCase, setLastCase] = useState<string | null>(localStorage.getItem('aura:lastCase'))
  const [booted, setBooted] = useState(() => sessionStorage.getItem('aura:booted') === '1')
  const finishBoot = () => { sessionStorage.setItem('aura:booted', '1'); setBooted(true) }

  useEffect(() => {
    const tick = async () => {
      try {
        setHealth(await api.health())
        setPending((await api.approvals()).length)
      } catch { /* API still starting */ }
    }
    tick()
    const t = setInterval(tick, 2500)
    return () => clearInterval(t)
  }, [])

  useEffect(() => {
    if ((page === 'case' || page === 'report') && arg) {
      localStorage.setItem('aura:lastCase', arg)
      setLastCase(arg)
    }
  }, [page, arg])

  const eng = engine || health?.engine_default || 'direct'
  const setEngine = (e: string) => { localStorage.setItem('aura:engine', e); setEngineState(e) }
  const caseId = (page === 'case' || page === 'report') && arg ? arg : lastCase

  const systems = [
    { label: 'TrueForge', ok: !!health?.trueforge },
    { label: 'Groq models', ok: !!health?.groq, warn: !health?.groq },
    { label: 'Billing API', ok: !health?.chaos?.billing, warn: !!health?.chaos?.billing, note: health?.chaos?.billing },
    { label: 'Policy in sync', ok: !!health?.policy?.in_sync },
  ]

  return (
    <MotionConfig reducedMotion="user">
      <div className="backdrop" />
      {!booted && <Boot onDone={finishBoot} />}
      <div className="relative z-10 h-full p-4 lg:p-6">
        <motion.div className="frame flex h-full gap-4 p-3 lg:gap-5 lg:p-4"
          initial={false} animate={booted ? { opacity: 1, scale: 1, filter: 'blur(0px)' } : { opacity: 0, scale: 0.965, filter: 'blur(10px)' }}
          transition={{ duration: 0.9, ease: EASE_OUT }}>
          {/* Sidebar */}
          <aside className="card flex w-[232px] shrink-0 flex-col rounded-[28px] px-4 py-6 max-md:hidden">
            <div className="flex items-center gap-2.5 px-2">
              <img src="/aura.svg" className="h-9 w-9" alt="" />
              <span className="text-[22px] font-bold tracking-tight">Aura</span>
            </div>
            <nav className="mt-9 space-y-1" aria-label="Main">
              {NAV.map((n, i) => {
                const active = page === n.id
                const target = (n.id === 'case' || n.id === 'report') && caseId ? `/${n.id}/${caseId}` : `/${n.id}`
                return (
                  <motion.button key={n.id} onClick={() => go(target)} aria-current={active ? 'page' : undefined}
                    initial={false} animate={booted ? { opacity: 1, x: 0 } : { opacity: 0, x: -14 }} transition={{ delay: booted ? 0.25 + i * 0.05 : 0, duration: 0.5, ease: EASE_OUT }}
                    className={`relative flex h-11 w-full items-center gap-3 rounded-full px-4 text-[14px] font-medium transition-colors ${active ? 'text-white' : 'text-neutral-600 hover:bg-soft hover:text-ink'}`}>
                    {active && <motion.span layoutId="nav-pill" className="absolute inset-0 rounded-full bg-ink" transition={{ type: 'spring', stiffness: 500, damping: 40 }} />}
                    <n.icon className="relative h-[18px] w-[18px]" strokeWidth={1.9} />
                    <span className="relative">{n.label}</span>
                    <AnimatePresence>
                      {n.id === 'approvals' && pending > 0 && <motion.span key="badge" initial={{ scale: 0 }} animate={{ scale: 1 }} exit={{ scale: 0 }} transition={{ type: 'spring', bounce: 0.5, visualDuration: 0.35 }}
                        className="relative ml-auto grid h-5 min-w-5 place-items-center rounded-full bg-ember px-1.5 text-[11px] font-bold text-ink">{pending}</motion.span>}
                    </AnimatePresence>
                  </motion.button>
                )
              })}
            </nav>

            <div className="mt-9 px-2 text-[13px] font-medium text-neutral-400">Agent runs on</div>
            <div className="mt-2.5 grid grid-cols-2 gap-1 rounded-full bg-soft p-1">
              {[['trueforge', 'TrueForge'], ['direct', 'Pipeline']].map(([id, label]) => (
                <button key={id} onClick={() => setEngine(id)}
                  className={`h-8 rounded-full text-[12.5px] font-medium transition ${eng === id ? 'bg-white text-ink shadow-sm' : 'text-neutral-500'}`}>{label}</button>
              ))}
            </div>

            <div className="mt-7 px-2 text-[13px] font-medium text-neutral-400">Systems</div>
            <ul className="mt-2.5 space-y-2.5 px-2">
              {systems.map(s => (
                <li key={s.label} className="flex items-center gap-2.5 text-[13.5px] text-neutral-700">
                  <span className={`h-2 w-2 rounded-full ${s.ok ? 'bg-ink' : s.warn ? 'bg-ember' : 'bg-deny'}`} />
                  {s.label}
                  {s.note && <span className="ml-auto text-[12px] text-neutral-400">{s.note}</span>}
                </li>
              ))}
            </ul>

            <button onClick={() => go('/controls')}
              className={`mt-auto flex h-11 items-center gap-3 rounded-full px-4 text-[14px] font-medium transition ${page === 'controls' ? 'bg-ink text-white' : 'text-neutral-600 hover:bg-soft'}`}>
              <SlidersHorizontal className="h-[18px] w-[18px]" strokeWidth={1.9} />Policy & controls
            </button>
          </aside>

          {/* Main */}
          <div className="flex min-w-0 flex-1 flex-col">
            <header className="flex items-center justify-between gap-4 px-2 pb-5 pt-3">
              <h1 className="text-[28px] font-semibold tracking-[-0.03em]">{greeting()}, Priya</h1>
              <div className="flex items-center gap-3">
                <Button onClick={() => setNewOpen(true)}><Plus className="h-4 w-4" />New ticket</Button>
                <IconButton label={`${pending} approvals waiting`} badge={pending} onClick={() => go('/approvals')}><Bell className="h-[18px] w-[18px]" /></IconButton>
                <div className="grid h-11 w-11 place-items-center rounded-full bg-ink text-[13px] font-semibold text-white" title="Priya S., Billing manager">PS</div>
              </div>
            </header>
            <main className="scroll-thin min-h-0 flex-1 overflow-y-auto px-2 pb-4">
              <AnimatePresence mode="wait">
                <motion.div key={page + (arg ?? '')}
                  initial={{ opacity: 0, y: 14, filter: 'blur(6px)' }} animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }} exit={{ opacity: 0, y: -8, filter: 'blur(4px)' }}
                  transition={{ duration: 0.38, ease: EASE_OUT }}>
                  {page === 'inbox' && <Inbox engine={eng} />}
                  {page === 'case' && <LiveCase caseId={caseId} />}
                  {page === 'approvals' && <Approvals />}
                  {page === 'report' && <Report caseId={caseId} />}
                  {page === 'dashboard' && <Dashboard />}
                  {page === 'audit' && <Audit initialTicket={arg} />}
                  {page === 'controls' && <Controls health={health} />}
                </motion.div>
              </AnimatePresence>
            </main>
          </div>
        </motion.div>
      </div>
      <AnimatePresence>
        {newOpen && <NewTicket onClose={() => setNewOpen(false)} onCreated={async t => {
          setNewOpen(false)
          const r = await api.run(t.id, eng)
          go(`/case/${r.case_id}`)
        }} />}
      </AnimatePresence>
    </MotionConfig>
  )
}

export function SectionTitle({ children, right }: { children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <div className="mb-3 mt-7 flex items-center justify-between px-1">
      <h2 className="text-[19px] font-semibold tracking-tight">{children}</h2>
      {right}
    </div>
  )
}
