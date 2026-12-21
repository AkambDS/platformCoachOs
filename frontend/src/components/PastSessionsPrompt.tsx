import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { activitiesApi } from '../api/client'
import { useAuthStore } from '../store/auth'
import { DEMO_WORKSPACE_SLUG } from '../constants/demo'
import { apiErrorMessage } from '../lib/apiError'
import { Modal } from './ui'

// "N past sessions are still Scheduled" — shown on the Dashboard and Activities page.
// Past sessions nobody marked Completed / Missed skew reports and look like upcoming
// work. The coach reviews them here and marks them in one go (no email is sent).
// Backend: GET /api/activities/needs-update/, POST /api/activities/bulk-status/
// (both scoped to the caller's own sessions; the owner sees the whole workspace).

const fmt = (iso: string) => new Date(iso).toLocaleString('en-US', {
  weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit',
})

export default function PastSessionsPrompt() {
  const { user, workspace } = useAuthStore() as any
  const isOwner = user?.role === 'business_owner'
  const canEdit = isOwner || !!user?.tab_permissions?.activities?.edit
  const isDemo = workspace?.slug === DEMO_WORKSPACE_SLUG
  const enabled = canEdit && !isDemo
  const qc = useQueryClient()
  const [open, setOpen] = useState(false)
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [error, setError] = useState('')
  const [done, setDone] = useState('')

  const { data } = useQuery({
    queryKey: ['activities', 'needs-update'],
    queryFn: () => activitiesApi.needsUpdate().then(r => r.data),
    enabled,
    staleTime: 60_000,
  })
  const count: number = data?.count || 0
  const rows: any[] = data?.results || []

  const mark = useMutation({
    mutationFn: ({ ids, status }: { ids: string[]; status: 'completed' | 'missed' }) =>
      activitiesApi.bulkStatus(ids, status).then(r => ({ ...r.data, status })),
    onSuccess: (res: any) => {
      setError('')
      setDone(`${res.updated} session${res.updated === 1 ? '' : 's'} marked ${res.status === 'completed' ? 'Completed' : 'Missed'}.`)
      setPicked(new Set())
      qc.invalidateQueries({ queryKey: ['activities'] })
      qc.invalidateQueries({ queryKey: ['client-activities'] })
    },
    onError: (e: any) => setError(apiErrorMessage(e, 'Could not update the sessions.')),
  })

  if (!enabled || (count === 0 && !open)) return null

  const openReview = () => {
    setPicked(new Set(rows.map(r => r.id)))
    setError(''); setDone(''); setOpen(true)
  }
  const toggle = (id: string) => setPicked(p => {
    const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n
  })
  const allPicked = rows.length > 0 && rows.every(r => picked.has(r.id))
  const ids = Array.from(picked)

  return (
    <>
      <div role="status" style={{
        display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 18,
        padding: '10px 16px', background: '#fbf1e6', border: '1px solid #f0d9bd', borderRadius: 6,
        fontSize: 13.5, color: '#6e3d10',
      }}>
        <span style={{ flex: 1, minWidth: 220 }}>
          <strong>{count} past session{count === 1 ? ' is' : 's are'} still marked Scheduled.</strong>{' '}
          Mark {count === 1 ? 'it' : 'them'} Completed or Missed so your reports stay accurate.
        </span>
        <button className="btn btn-dark btn-sm" onClick={openReview}>Review</button>
      </div>

      {open && (
        <Modal size="lg" title="Past sessions to update" onClose={() => setOpen(false)} footer={
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', width: '100%', flexWrap: 'wrap' }}>
            <span style={{ fontSize: 12.5, color: 'var(--muted)', flex: 1 }}>
              {picked.size} selected · no email is sent to clients
            </span>
            <button className="btn btn-outline btn-sm" onClick={() => setOpen(false)}>Close</button>
            <button className="btn btn-outline btn-sm" disabled={!ids.length || mark.isPending}
              onClick={() => mark.mutate({ ids, status: 'missed' })}>Mark missed</button>
            <button className="btn btn-dark btn-sm" disabled={!ids.length || mark.isPending}
              onClick={() => mark.mutate({ ids, status: 'completed' })}>
              {mark.isPending ? 'Saving…' : 'Mark completed'}
            </button>
          </div>
        }>
          {done && <div style={{ background: '#e6f0e9', color: '#2a5c35', padding: '8px 12px', borderRadius: 4, fontSize: 13, marginBottom: 10 }}>{done}</div>}
          {error && <div style={{ background: '#fdecea', color: '#a93226', padding: '8px 12px', borderRadius: 4, fontSize: 13, marginBottom: 10 }}>{error}</div>}
          {rows.length === 0 ? (
            <div style={{ color: 'var(--muted)', fontSize: 13.5, padding: '12px 0' }}>All past sessions are up to date.</div>
          ) : (
            <>
              <p style={{ fontSize: 13, color: 'var(--muted)', margin: '0 0 10px' }}>
                These sessions have already taken place but are still marked Scheduled. Untick any that didn’t happen as planned, then choose a status.
                {count > rows.length && <> Showing the latest {rows.length} of {count}.</>}
              </p>
              <div style={{ maxHeight: 380, overflowY: 'auto', border: '1px solid var(--border)', borderRadius: 4 }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                  <thead>
                    <tr style={{ background: 'var(--surface)', position: 'sticky', top: 0 }}>
                      <th style={{ padding: '8px 10px', width: 32 }}>
                        <input type="checkbox" aria-label="Select all" checked={allPicked}
                          onChange={() => setPicked(allPicked ? new Set() : new Set(rows.map(r => r.id)))} />
                      </th>
                      <th style={{ padding: '8px 10px', textAlign: 'left', fontWeight: 600 }}>When</th>
                      <th style={{ padding: '8px 10px', textAlign: 'left', fontWeight: 600 }}>Client</th>
                      <th style={{ padding: '8px 10px', textAlign: 'left', fontWeight: 600 }}>Session</th>
                      {isOwner && <th style={{ padding: '8px 10px', textAlign: 'left', fontWeight: 600 }}>Coach</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map(r => (
                      <tr key={r.id} style={{ borderTop: '1px solid var(--border)', cursor: 'pointer' }} onClick={() => toggle(r.id)}>
                        <td style={{ padding: '8px 10px' }}>
                          <input type="checkbox" aria-label={`Select ${r.title} on ${fmt(r.start_at)}`} checked={picked.has(r.id)}
                            onChange={() => toggle(r.id)} onClick={e => e.stopPropagation()} />
                        </td>
                        <td style={{ padding: '8px 10px', whiteSpace: 'nowrap' }}>{fmt(r.start_at)}</td>
                        <td style={{ padding: '8px 10px' }}>{r.client_name || '—'}</td>
                        <td style={{ padding: '8px 10px' }}>{r.title}</td>
                        {isOwner && <td style={{ padding: '8px 10px', color: 'var(--muted)' }}>{r.coach_name || '—'}</td>}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </Modal>
      )}
    </>
  )
}
