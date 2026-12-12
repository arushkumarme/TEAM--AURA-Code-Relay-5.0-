import { motion } from 'motion/react'
import type { ReactNode } from 'react'
import { Count } from './fx'

const tones: Record<string, string> = {
  plain: 'bg-soft text-neutral-700',
  ink: 'bg-ink text-white',
  line: 'ring-1 ring-inset ring-neutral-200 text-neutral-700',
  ember: 'bg-ember/15 text-[#a8480f]',
  deny: 'bg-deny/10 text-deny',
  go: 'bg-go/10 text-go',
  dark: 'bg-white/10 text-white/80',
}

export function Chip({ tone = 'plain', children, className = '' }: { tone?: string; children: ReactNode; className?: string }) {
  return <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-[12px] font-medium leading-none ${tones[tone] ?? tones.plain} ${className}`}>{children}</span>
}

export const STATUS: Record<string, { label: string; tone: string; dot: string }> = {
  new: { label: 'New', tone: 'line', dot: 'bg-neutral-400' },
  running: { label: 'Agent working', tone: 'plain', dot: 'bg-ember breathe' },
  awaiting_approval: { label: 'Waiting for you', tone: 'ember', dot: 'bg-ember breathe' },
  resolved: { label: 'Resolved', tone: 'go', dot: 'bg-go' },
  escalated: { label: 'With a specialist', tone: 'plain', dot: 'bg-neutral-800' },
}

export function StatusChip({ status }: { status: string }) {
  const s = STATUS[status] ?? { label: status, tone: 'plain', dot: 'bg-neutral-400' }
  return <Chip tone={s.tone}><span className={`h-1.5 w-1.5 rounded-full ${s.dot}`} />{s.label}</Chip>
}

export function Button({ children, onClick, variant = 'ink', className = '', disabled, size = 'md', type = 'button' }: {
  children: ReactNode; onClick?: () => void; variant?: 'ink' | 'white' | 'ghost' | 'line' | 'ember' | 'onink';
  className?: string; disabled?: boolean; size?: 'sm' | 'md' | 'lg'; type?: 'button' | 'submit'
}) {
  const v = {
    ink: 'bg-ink text-white hover:bg-neutral-800',
    white: 'bg-white text-ink hover:bg-neutral-100',
    onink: 'bg-white/10 text-white hover:bg-white/15',
    ghost: 'text-neutral-600 hover:bg-black/5',
    line: 'bg-white text-ink ring-1 ring-inset ring-neutral-200 hover:bg-neutral-50',
    ember: 'bg-ember text-ink hover:brightness-105',
  }[variant]
  const s = { sm: 'h-8 px-3 text-[13px]', md: 'h-10 px-4 text-sm', lg: 'h-12 px-6 text-[15px]' }[size]
  return (
    <motion.button type={type} whileTap={{ scale: 0.97 }} onClick={onClick} disabled={disabled}
      className={`inline-flex shrink-0 items-center justify-center gap-2 rounded-full font-medium transition-colors disabled:opacity-40 ${v} ${s} ${className}`}>
      {children}
    </motion.button>
  )
}

export function IconButton({ children, onClick, label, badge, className = '' }: { children: ReactNode; onClick?: () => void; label: string; badge?: number; className?: string }) {
  return (
    <button onClick={onClick} aria-label={label} title={label}
      className={`relative grid h-11 w-11 place-items-center rounded-full bg-white text-ink shadow-[0_8px_20px_-12px_rgba(0,0,0,.35)] transition hover:bg-neutral-50 ${className}`}>
      {children}
      {!!badge && <span className="absolute -right-0.5 -top-0.5 grid h-5 min-w-5 place-items-center rounded-full bg-ember px-1 text-[11px] font-bold text-ink">{badge}</span>}
    </button>
  )
}

export function Card({ children, className = '', title, right, ink }: { children: ReactNode; className?: string; title?: ReactNode; right?: ReactNode; ink?: boolean }) {
  return (
    <section className={`${ink ? 'card-ink' : 'card'} ${className}`}>
      {title && (
        <header className="flex items-center justify-between gap-3 px-6 pt-5">
          <h2 className={`text-[17px] font-semibold tracking-tight ${ink ? 'text-white' : 'text-ink'}`}>{title}</h2>
          {right}
        </header>
      )}
      {children}
    </section>
  )
}

/** Small tile used inside ink cards, like the reference's Projects / In progress / Completed tiles. */
export function Tile({ icon: I, value, label, active }: { icon?: any; value: ReactNode; label: string; active?: boolean }) {
  return (
    <div className={`rounded-2xl p-3.5 ${active ? 'bg-white text-ink' : 'bg-white/[.08] text-white'}`}>
      {I && <div className={`mb-3 grid h-8 w-8 place-items-center rounded-full ${active ? 'bg-ink text-white' : 'bg-white/10'}`}><I className="h-4 w-4" /></div>}
      <div className="num text-[28px] font-semibold leading-none"><Count value={value} /></div>
      <div className={`mt-1.5 text-[13px] ${active ? 'text-neutral-500' : 'text-white/55'}`}>{label}</div>
    </div>
  )
}

export function Ring({ pct, size = 44, stroke = 4, color = '#000', track = '#ececef', children }: { pct: number; size?: number; stroke?: number; color?: string; track?: string; children?: ReactNode }) {
  const r = (size - stroke) / 2, c = 2 * Math.PI * r
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg viewBox={`0 0 ${size} ${size}`} className="-rotate-90" width={size} height={size}>
        <circle cx={size / 2} cy={size / 2} r={r} stroke={track} strokeWidth={stroke} fill="none" />
        <motion.circle cx={size / 2} cy={size / 2} r={r} stroke={color} strokeWidth={stroke} fill="none" strokeLinecap="round"
          strokeDasharray={c} initial={{ strokeDashoffset: c }} animate={{ strokeDashoffset: c * (1 - Math.max(0, Math.min(1, pct))) }}
          transition={{ duration: 1.2, ease: [0.16, 1, 0.3, 1], delay: 0.15 }} />
      </svg>
      <div className="absolute inset-0 grid place-items-center">{children}</div>
    </div>
  )
}

export const ROLE_LABEL: Record<string, string> = {
  billing_manager: 'Billing manager', support_agent: 'Support agent', csm: 'Customer success manager',
  trust_safety: 'Trust & Safety', security: 'Security on-call',
}

export const ACTION_LABEL: Record<string, string> = {
  issue_refund: 'Refund duplicate charge', restore_access: 'Restore workspace access', send_reply: 'Send customer reply',
  escalate: 'Hand to a specialist', create_incident: 'Open incident', add_internal_note: 'Add internal note',
  schedule_followup: 'Schedule follow-up', change_plan: 'Change plan', reset_mfa: 'Reset MFA',
}

export const AGENT_LABEL: Record<string, string> = {
  orchestrator: 'Orchestrator', triage: 'Triage', billing: 'Billing investigator', knowledge: 'Knowledge', memory: 'Memory',
  resolution: 'Resolution', policy: 'Policy engine', executor: 'Executor', human: 'Approver', report: 'Report writer',
  system: 'System', security: 'Security',
}
