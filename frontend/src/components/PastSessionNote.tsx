// Shown in the "new session" forms (Calendar, Activities, client page) when the chosen
// start time has already passed — e.g. a coach logging sessions after the fact. Such a
// session defaults to Completed and never emails the client (the backend refuses to send
// session emails for past sessions anyway — tasks/email.py::_session_already_started).

export type PastStatus = 'completed' | 'missed' | 'scheduled'

/** True when a local "YYYY-MM-DDTHH:MM" value is before now. */
export const isPastLocal = (local: string) => !!local && new Date(local).getTime() < Date.now()

export default function PastSessionNote({ value, onChange, isSeries }: {
  value: PastStatus; onChange: (v: PastStatus) => void; isSeries?: boolean
}) {
  return (
    <div role="note" style={{
      marginTop: 4, padding: '12px 14px', background: '#fbf1e6', border: '1px solid #f0d9bd',
      borderRadius: 6, fontSize: 13, color: '#6e3d10', lineHeight: 1.5,
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <strong>This date has already passed.</strong>
        <span>Save it as</span>
        <select className="fselect" value={value} onChange={e => onChange(e.target.value as PastStatus)}
          style={{ width: 'auto', height: 30, padding: '0 8px', fontSize: 13 }}>
          <option value="completed">Completed</option>
          <option value="missed">Missed</option>
          <option value="scheduled">Scheduled</option>
        </select>
      </div>
      <div style={{ fontSize: 12, marginTop: 4 }}>
        No confirmation or reminder email is sent to the client for a past session.
        {isSeries && value === 'completed' && ' Earlier repeats in the series are also saved as Completed; future repeats stay Scheduled.'}
        {isSeries && value !== 'completed' && ' Future repeats stay Scheduled.'}
      </div>
    </div>
  )
}
