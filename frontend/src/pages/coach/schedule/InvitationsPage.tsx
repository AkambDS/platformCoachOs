import { useState } from 'react'
import AppShell from '../../../components/layout/AppShell'
import { Modal, useToast } from '../../../components/ui'
import ScheduleTabs from './ScheduleTabs'
import InviteClientsDialog from './InviteClientsDialog'
import { useScheduleReadOnly } from './SchedulePanels'
import { usePreviewStore, isOpenInvitation, waitingCount, bookedCount, type Invitation, type Recipient } from './previewStore'
import { fmtDate, fmtTime, todayIso } from './availabilityLogic'

// Schedule → Invitations (design §5.7, mock-up C9). SAMPLE DATA preview: reminders and
// cancellations only change the in-memory store — no email is sent.

const STATUS: Record<Recipient['status'], { label: string; cls: string }> = {
  booked:    { label: 'Booked',    cls: 'pill-green' },
  opened:    { label: 'Opened',    cls: 'pill-gold' },
  sent:      { label: 'Sent',      cls: 'pill-grey' },
  expired:   { label: 'Expired',   cls: 'pill-red' },
  cancelled: { label: 'Cancelled', cls: 'pill-grey' },
}
const short = (d: string) => fmtDate(d, { month: 'short', day: 'numeric' })

export default function InvitationsPage() {
  const { invitations, updateInvitation } = usePreviewStore()
  const { canEdit, isDemo } = useScheduleReadOnly()
  const { show, el } = useToast()
  const [filter, setFilter] = useState<'open' | 'past' | 'all'>('open')
  const [inviting, setInviting] = useState(false)
  const [cancelling, setCancelling] = useState<Invitation | null>(null)

  const list = invitations.filter(i => filter === 'all' ? true : filter === 'open' ? isOpenInvitation(i) : !isOpenInvitation(i))
  const today = todayIso()

  const remind = (inv: Invitation, clientId?: string) => {
    let n = 0
    updateInvitation(inv.id, i => ({
      ...i, recipients: i.recipients.map(r => {
        const waiting = r.status === 'sent' || r.status === 'opened'
        if (!waiting || (clientId && r.clientId !== clientId) || r.remindedAt === today) return r
        n++; return { ...r, remindedAt: today }
      }),
    }))
    show(n ? `Preview — reminder recorded for ${n} client${n > 1 ? 's' : ''} (no email sent)` : 'Already reminded today', n ? 'success' : 'info')
  }

  return (
    <AppShell>
      <ScheduleTabs />
      <div className="page-body">
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 18 }}>
          <div role="tablist" aria-label="Filter" style={{ display: 'flex', border: '1px solid var(--border)', borderRadius: 6, overflow: 'hidden' }}>
            {(['open', 'past', 'all'] as const).map(f => (
              <button key={f} role="tab" aria-selected={filter === f} onClick={() => setFilter(f)} style={{
                padding: '6px 14px', fontSize: 12, fontWeight: 500, border: 'none', cursor: 'pointer',
                background: filter === f ? 'var(--ink)' : '#fff', color: filter === f ? '#fff' : 'var(--muted)',
              }}>{f === 'open' ? 'Open' : f === 'past' ? 'Expired / cancelled' : 'All'}</button>
            ))}
          </div>
          <span style={{ flex: 1 }} />
          <button className="btn btn-dark" disabled={!canEdit} onClick={() => setInviting(true)}>Invite clients to pick a time</button>
        </div>
        {isDemo && <div style={{ background: '#eeebe6', color: 'var(--muted)', padding: '10px 14px', borderRadius: 4, fontSize: 13, marginBottom: 16 }}>Off in demo — invitations can’t be sent from the demo workspace.</div>}

        {list.length === 0 && (
          <div className="card"><div className="card-body" style={{ textAlign: 'center', color: 'var(--muted)', padding: 40 }}>
            {filter === 'open' ? 'No open invitations. Invite clients to pick a time from your availability.' : 'Nothing here yet.'}
          </div></div>
        )}

        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {list.map(inv => {
            const open = isOpenInvitation(inv)
            const state = inv.cancelled ? 'Cancelled' : open ? 'Open' : 'Expired'
            const waiting = waitingCount(inv)
            return (
              <div key={inv.id} className="card" style={{ overflow: 'hidden', opacity: open ? 1 : 0.85 }}>
                <div className="card-hdr" style={{ flexWrap: 'wrap', gap: 10 }}>
                  <span style={{ textTransform: 'none', letterSpacing: 0, fontSize: 13.5, fontWeight: 600, color: 'var(--ink)' }}>
                    {inv.sessionType}
                    <span style={{ fontWeight: 400, color: 'var(--muted)', marginLeft: 8 }}>
                      sent {short(inv.sentAt)} to {inv.recipients.length} · {inv.cancelled ? 'cancelled' : open ? `expires ${short(inv.expiresAt)}` : `expired ${short(inv.expiresAt)}`}
                      {inv.reminderDays ? ` · auto-reminder after ${inv.reminderDays} day${inv.reminderDays > 1 ? 's' : ''}` : ' · no auto-reminder'}
                      {inv.timesSource === 'picked' ? ` · ${inv.pickedTimes?.length || 0} picked times` : ''}
                    </span>
                  </span>
                  <span style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                    <span className={`pill ${open ? 'pill-blue' : 'pill-grey'}`}>{state}</span>
                    <span className="pill pill-green">{bookedCount(inv)} booked</span>
                    {open && waiting > 0 && <span className="pill pill-gold">{waiting} waiting</span>}
                    {open && waiting > 0 && canEdit && <button className="btn btn-outline btn-sm" onClick={() => remind(inv)}>Remind {waiting}</button>}
                    {open && canEdit && <button className="btn btn-outline btn-sm" onClick={() => setCancelling(inv)}>Cancel invitation</button>}
                  </span>
                </div>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13.5 }}>
                  <tbody>
                    {inv.recipients.map(r => {
                      const st = STATUS[r.status]
                      const waitingR = r.status === 'sent' || r.status === 'opened'
                      const detail = r.status === 'booked' ? r.bookedAt
                        : r.status === 'opened' ? `Opened ${short(r.openedAt || inv.sentAt)} · not booked yet`
                        : r.status === 'sent' ? 'Not opened yet'
                        : r.status === 'expired' ? 'Never booked' : 'Link stopped'
                      return (
                        <tr key={r.clientId}>
                          <td style={{ padding: '10px 18px', borderTop: '1px solid #ede9e1', width: 110 }}><span className={`pill ${st.cls}`}>{st.label}</span></td>
                          <td style={{ padding: '10px 12px', borderTop: '1px solid #ede9e1', fontWeight: 600 }}>
                            {r.name}{r.ownTimes && <span className="pill pill-blue" style={{ marginLeft: 8 }}>Own times</span>}
                          </td>
                          <td style={{ padding: '10px 12px', borderTop: '1px solid #ede9e1', color: 'var(--ink-soft)' }}>
                            {detail}{r.remindedAt && waitingR ? ` · reminded ${short(r.remindedAt)}` : ''}
                          </td>
                          <td style={{ padding: '10px 18px', borderTop: '1px solid #ede9e1', textAlign: 'right' }}>
                            {open && waitingR && canEdit && (
                              <button className="btn btn-ghost btn-sm" disabled={r.remindedAt === today}
                                title={r.remindedAt === today ? 'At most one reminder a day' : undefined}
                                onClick={() => remind(inv, r.clientId)}>Remind</button>
                            )}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
                {inv.timesSource === 'picked' && inv.pickedTimes && inv.pickedTimes.length > 0 && (
                  <div style={{ padding: '10px 18px', borderTop: '1px solid #ede9e1', fontSize: 12.5, color: 'var(--muted)' }}>
                    Times offered: {inv.pickedTimes.map(k => `${fmtDate(k.slice(0, 10))} ${fmtTime(k.slice(11))}`).join(' · ')}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </div>

      {inviting && <InviteClientsDialog onClose={() => setInviting(false)} onSent={t => { show(t); setFilter('open') }} />}

      {cancelling && (
        <Modal title="Cancel this invitation?" onClose={() => setCancelling(null)} footer={
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', width: '100%' }}>
            <button className="btn btn-outline btn-sm" onClick={() => setCancelling(null)}>Keep it</button>
            <button className="btn btn-danger btn-sm" onClick={() => {
              updateInvitation(cancelling.id, i => ({
                ...i, cancelled: true,
                recipients: i.recipients.map(r => (r.status === 'sent' || r.status === 'opened') ? { ...r, status: 'cancelled' as const } : r),
              }))
              setCancelling(null); show('Preview — invitation cancelled (not saved)')
            }}>Cancel invitation</button>
          </div>
        }>
          <p style={{ fontSize: 14, lineHeight: 1.6, margin: 0 }}>
            The {waitingCount(cancelling)} client{waitingCount(cancelling) === 1 ? '' : 's'} who haven’t booked will see
            “This invitation was cancelled — contact your coach”. <b>Sessions already booked ({bookedCount(cancelling)}) are kept.</b>
            {cancelling.timesSource === 'picked' && ' The times you picked for this invitation are released.'}
          </p>
        </Modal>
      )}
      {el}
    </AppShell>
  )
}
