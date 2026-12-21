import { NavLink } from 'react-router-dom'
import { usePreviewStore, isOpenInvitation } from './previewStore'
import { CalendarFailingBanner } from './SchedulePanels'

// Tab bar shared by the three Schedule pages (design §1a). Same look as the Settings tabs:
// cream bar, gold underline on the active tab.
const TABS = [
  { to: '/schedule',              label: 'Calendar',    end: true  },
  { to: '/schedule/availability', label: 'Availability', end: false },
  { to: '/schedule/invitations',  label: 'Invitations',  end: false },
]

export default function ScheduleTabs() {
  const openCount = usePreviewStore(s => s.invitations.filter(isOpenInvitation).length)
  return (
    <>
    <div role="tablist" aria-label="Schedule" style={{
      background: '#f7f4ef', borderBottom: '1px solid var(--border)', padding: '0 28px',
      display: 'flex', alignItems: 'center', flexWrap: 'wrap', flexShrink: 0,
    }}>
      {TABS.map(t => (
        <NavLink key={t.to} to={t.to} end={t.end} role="tab"
          style={({ isActive }) => ({
            padding: '12px 18px', fontSize: 13, fontWeight: 500, textDecoration: 'none',
            color: isActive ? 'var(--ink)' : 'var(--muted)',
            borderBottom: `2px solid ${isActive ? 'var(--gold)' : 'transparent'}`,
          })}>
          {t.label}
          {t.label === 'Invitations' && openCount > 0 && (
            <span style={{ marginLeft: 6, fontSize: 11, fontWeight: 600, padding: '1px 7px', borderRadius: 10, background: 'var(--ink)', color: '#fff' }}>{openCount}</span>
          )}
        </NavLink>
      ))}
      <span style={{ flex: 1 }} />
      <span title="New scheduling screens — preview on sample data, not saved yet" style={{
        fontSize: 10.5, fontWeight: 700, letterSpacing: '.08em', textTransform: 'uppercase',
        padding: '3px 9px', borderRadius: 2, background: 'rgba(184,146,46,.14)', color: '#7a5c10',
      }}>Preview</span>
    </div>
    <CalendarFailingBanner />
    </>
  )
}
