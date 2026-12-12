export type Ev = {
  id: number; ts: string; t: number; type: string; agent: string; title: string; detail: string;
  status: 'ok' | 'warn' | 'error' | 'running'; data: any; case_id?: string
}

export type Ticket = {
  id: string; customer_id: string; channel: string; subject: string; body: string; language: string;
  received: string; status: string; tier: string; outcome: string | null;
  customer: { name: string; contact: string; tier: string; email: string };
  case: { id: string; status: string; engine: string } | null; pending_approvals: number
}

export type Approval = {
  id: string; case_id: string; ticket_id: string; action: string; params: any; role: string; risk: string;
  reasons: string[]; evidence: string[]; status: string; requested: string; decided_by: string | null;
  ticket: any; customer: any; findings: any; memories: any[]; payload_hash: string; decision_id: string
}

async function j<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, { headers: { 'content-type': 'application/json' }, ...init })
  if (!r.ok) throw new Error(await r.text())
  return r.json()
}

export const api = {
  health: () => j<any>('/api/health'),
  tickets: () => j<Ticket[]>('/api/tickets'),
  newTicket: (b: any) => j<Ticket>('/api/tickets', { method: 'POST', body: JSON.stringify(b) }),
  run: (id: string, engine?: string) => j<{ case_id: string; engine: string }>(`/api/tickets/${id}/run`, { method: 'POST', body: JSON.stringify({ engine }) }),
  case: (id: string) => j<any>(`/api/cases/${id}`),
  approvals: (status = 'pending') => j<Approval[]>(`/api/approvals?status=${status}`),
  decide: (id: string, decision: string, by: string, comment = '') =>
    j<any>(`/api/approvals/${id}`, { method: 'POST', body: JSON.stringify({ decision, by, comment }) }),
  dashboard: () => j<any>('/api/dashboard'),
  audit: (ticket?: string) => j<any>(`/api/audit${ticket ? `?ticket_id=${ticket}` : ''}`),
  chaos: (billing: string | null) => j<any>('/api/chaos', { method: 'POST', body: JSON.stringify({ billing }) }),
  reset: () => j<any>('/api/reset', { method: 'POST' }),
  policy: () => j<any>('/api/policy'),
  replays: () => j<any[]>('/api/replays'),
  replay: (id: string) => j<any>(`/api/replays/${id}`),
}

export function money(n: number) {
  return '$' + Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

export function ago(iso: string) {
  const s = (Date.now() - new Date(iso).getTime()) / 1000
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.round(s / 60)}m ago`
  if (s < 86400) return `${Math.round(s / 3600)}h ago`
  return `${Math.round(s / 86400)}d ago`
}
