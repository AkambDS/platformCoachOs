// Contact → Details → Setup progress bar shared by New Client (wizard) and Edit client, so
// both forms look and read the same. Done steps show a green ✓; clicking a step calls onGo.
export const CLIENT_FORM_STEPS = [
  { name: 'Contact', sub: 'Name, email, phone' },
  { name: 'Details', sub: 'Work, address, birthday' },
  { name: 'Setup',   sub: 'Status, coach, tags' },
]

export default function StepBar({ step, onGo, steps = CLIENT_FORM_STEPS, markDone = true }: {
  step: number
  onGo: (n: number) => void
  steps?: { name: string; sub: string }[]
  markDone?: boolean   // false in Edit: every step is just a section, nothing is "done"
}) {
  return (
    <ol style={{ listStyle: 'none', margin: 0, padding: '14px 24px', display: 'flex', gap: 12, flexWrap: 'wrap', borderBottom: '1px solid var(--border)' }}>
      {steps.map((s, i) => {
        const n = i + 1, cur = step === n, past = markDone && step > n
        return (
          <li key={s.name} style={{ display: 'flex', alignItems: 'center', gap: 12, flex: '1 1 150px', minWidth: 0 }}>
            <button type="button" onClick={() => onGo(n)} aria-current={cur ? 'step' : undefined}
              style={{ display: 'flex', alignItems: 'center', gap: 10, background: 'none', border: 'none', padding: '6px 0', cursor: 'pointer', fontFamily: 'inherit', color: 'inherit', minHeight: 44 }}>
              <span style={{
                width: 30, height: 30, borderRadius: '50%', display: 'grid', placeItems: 'center', fontWeight: 700, fontSize: 13, flexShrink: 0,
                background: cur ? '#1a2f4e' : past ? '#2f5a3b' : '#fff', color: cur || past ? '#fff' : 'var(--muted)',
                border: `2px solid ${cur ? '#1a2f4e' : past ? '#2f5a3b' : 'var(--border)'}`,
              }}>{past ? '✓' : n}</span>
              <span style={{ textAlign: 'left' }}>
                <span style={{ display: 'block', fontSize: 13, fontWeight: 700, color: cur ? 'var(--ink)' : 'var(--muted)' }}>{s.name}</span>
                <span style={{ display: 'block', fontSize: 11, color: 'var(--muted)' }}>{s.sub}</span>
              </span>
            </button>
            {n < steps.length && <span style={{ flex: 1, height: 2, minWidth: 16, background: past ? '#2f5a3b' : 'var(--border)' }} />}
          </li>
        )
      })}
    </ol>
  )
}
