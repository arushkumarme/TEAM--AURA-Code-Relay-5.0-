import { useEffect, useRef, useState, type ReactNode } from 'react'
import { animate, AnimatePresence, motion, useInView, useMotionValue, useReducedMotion, useTransform } from 'motion/react'

export const EASE_OUT = [0.16, 1, 0.3, 1] as const

/** Counts a number up from zero the first time it is seen, then glides between later values. Accepts "27.2m", "$0.0065", 64.4. */
export function Count({ value, duration = 1.1, className }: { value: ReactNode; duration?: number; className?: string }) {
  const str = String(value ?? '')
  const m = str.match(/^([^\d-]*)(-?[\d,]*\.?\d+)(.*)$/)
  const ref = useRef<HTMLSpanElement>(null)
  const inView = useInView(ref, { once: true })
  const reduce = useReducedMotion()
  const target = m ? parseFloat(m[2].replace(/,/g, '')) : 0
  const decimals = m && m[2].includes('.') ? m[2].split('.')[1].length : 0
  const mv = useMotionValue(0)
  const text = useTransform(() => `${m?.[1] ?? ''}${mv.get().toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}${m?.[3] ?? ''}`)

  useEffect(() => {
    if (!m || !inView) return
    if (reduce) { mv.set(target); return }
    const c = animate(mv, target, { duration: mv.get() === 0 ? duration : 0.5, ease: EASE_OUT })
    return () => c.stop()
  }, [target, inView, reduce]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!m || typeof value === 'object') return <span className={className}>{value}</span>
  return <motion.span ref={ref} className={className}>{text}</motion.span>
}

/** Headline that rises in word by word, used once per report. */
export function Words({ text, className, delay = 0 }: { text: string; className?: string; delay?: number }) {
  const words = text.split(' ')
  return (
    <span className={className} aria-label={text}>
      {words.map((w, i) => (
        <span key={i} aria-hidden className="inline-block overflow-hidden pb-[0.08em] align-bottom">
          <motion.span className="inline-block" initial={{ y: '105%', filter: 'blur(6px)' }} animate={{ y: 0, filter: 'blur(0px)' }}
            transition={{ duration: 0.7, delay: delay + i * 0.045, ease: EASE_OUT }}>
            {w}{i < words.length - 1 ? ' ' : ''}
          </motion.span>
        </span>
      ))}
    </span>
  )
}

/** Full-card confirmation shown the moment a person approves or rejects. */
export function Stamp({ ok, title, detail }: { ok: boolean; title: string; detail: string }) {
  return (
    <motion.div className="absolute inset-0 z-20 grid place-items-center bg-ink/92 backdrop-blur-sm"
      initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }}>
      <motion.span className={`absolute h-24 w-24 rounded-full ${ok ? 'bg-white' : 'bg-deny'}`}
        initial={{ scale: 0.4, opacity: 0.8 }} animate={{ scale: 9, opacity: 0 }} transition={{ duration: 1.1, ease: EASE_OUT }} />
      <div className="relative flex flex-col items-center text-center">
        <motion.div className={`grid h-20 w-20 place-items-center rounded-full ${ok ? 'bg-white text-ink' : 'bg-deny text-white'}`}
          initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: 'spring', bounce: 0.45, visualDuration: 0.45 }}>
          <svg viewBox="0 0 24 24" className="h-9 w-9" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
            {ok
              ? <motion.path d="M5 12.5l4.5 4.5L19 7.5" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.45, delay: 0.25, ease: 'easeOut' }} />
              : <>
                <motion.path d="M6 6l12 12" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.3, delay: 0.25 }} />
                <motion.path d="M18 6L6 18" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.3, delay: 0.45 }} />
              </>}
          </svg>
        </motion.div>
        <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.4, duration: 0.4 }}>
          <div className="mt-5 text-[22px] font-semibold tracking-[-0.02em] text-white">{title}</div>
          <div className="mt-1 text-[14px] text-white/55">{detail}</div>
        </motion.div>
      </div>
    </motion.div>
  )
}

/** Keeps something on screen for at least `ms` after `on` turns true. */
export function useHold(ms: number): [boolean, () => void] {
  const [on, setOn] = useState(false)
  const t = useRef<number | undefined>(undefined)
  useEffect(() => () => window.clearTimeout(t.current), [])
  return [on, () => { setOn(true); window.clearTimeout(t.current); t.current = window.setTimeout(() => setOn(false), ms) }]
}

// ------------------------------------------------------------------ boot

const BOOT_NODES = 9

/** Opening sequence, once per browser session: the mark draws, a signal runs the agent's path, then the console opens. */
export function Boot({ onDone }: { onDone: () => void }) {
  const reduce = useReducedMotion()
  const [show, setShow] = useState(true)
  useEffect(() => {
    const t = setTimeout(() => setShow(false), reduce ? 300 : 2300)
    return () => clearTimeout(t)
  }, [reduce])

  return (
    <AnimatePresence onExitComplete={onDone}>
      {show && (
        <motion.div key="boot" onClick={() => setShow(false)}
          className="fixed inset-0 z-[100] cursor-pointer bg-[#0a0a0b] text-white"
          exit={{ clipPath: 'inset(0 0 100% 0 round 0 0 48px 48px)' }} transition={{ duration: 0.75, ease: [0.76, 0, 0.24, 1] }}
          style={{ clipPath: 'inset(0 0 0% 0 round 0 0 0 0)' }}>
          <div className="grain grid h-full w-full place-items-center">
          <div className="flex flex-col items-center">
            <svg viewBox="0 0 64 64" className="h-20 w-20" fill="none">
              <motion.rect x="3" y="3" width="58" height="58" rx="17" stroke="white" strokeWidth="2"
                initial={{ pathLength: 0, opacity: 0 }} animate={{ pathLength: 1, opacity: 1 }} transition={{ duration: 0.8, ease: 'easeInOut' }} />
              <motion.circle cx="32" cy="32" r="13" stroke="white" strokeWidth="4.5"
                initial={{ pathLength: 0, rotate: -90 }} animate={{ pathLength: 1, rotate: 0 }} transition={{ duration: 0.7, delay: 0.35, ease: EASE_OUT }} />
              <motion.circle cx="44" cy="20" r="4" fill="#ff8a3d"
                initial={{ scale: 0 }} animate={{ scale: [0, 1.6, 1] }} transition={{ duration: 0.5, delay: 0.9 }} />
            </svg>
            <div className="mt-6 flex overflow-hidden text-[40px] font-bold tracking-[-0.04em]">
              {'Aura'.split('').map((c, i) => (
                <motion.span key={i} initial={{ y: '110%' }} animate={{ y: 0 }} transition={{ delay: 0.55 + i * 0.06, duration: 0.6, ease: EASE_OUT }}>{c}</motion.span>
              ))}
            </div>
            <motion.p className="mt-1 text-[14px] text-white/45" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.9 }}>
              Support ops copilot
            </motion.p>

            <div className="relative mt-10 flex h-3 w-[300px] items-center justify-between">
              <motion.span className="absolute inset-x-0 top-1/2 h-px origin-left bg-white/15"
                initial={{ scaleX: 0 }} animate={{ scaleX: 1 }} transition={{ delay: 0.9, duration: 0.5 }} />
              <motion.span className="absolute top-1/2 h-[2px] w-16 -translate-y-1/2 rounded-full bg-gradient-to-r from-transparent to-ember shadow-[0_0_12px_#ff8a3d]"
                initial={{ left: '-20%', opacity: 0 }} animate={{ left: '100%', opacity: [0, 1, 1, 0] }} transition={{ delay: 1.1, duration: 0.9, ease: 'easeInOut' }} />
              {Array.from({ length: BOOT_NODES }).map((_, i) => (
                <motion.span key={i} className="relative h-2.5 w-2.5 rounded-full"
                  initial={{ backgroundColor: 'rgba(255,255,255,.18)', scale: 0.6 }}
                  animate={{ backgroundColor: ['rgba(255,255,255,.18)', '#ff8a3d', '#5ce1f0'], scale: [0.6, 1.25, 1], boxShadow: ['0 0 0 rgba(0,0,0,0)', '0 0 14px #ff8a3d', '0 0 12px #5ce1f0'] }}
                  transition={{ delay: 1.15 + i * 0.085, duration: 0.6, times: [0, 0.35, 1] }} />
              ))}
            </div>
            <motion.p className="mt-4 text-[12.5px] text-white/35" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 1.4 }}>
              Connecting tools, policy and memory
            </motion.p>
          </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
