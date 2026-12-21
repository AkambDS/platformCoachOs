import { useState, useMemo, useRef, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { clientsApi, settingsApi, pipelineApi } from '../../api/client'
import AppShell from '../../components/layout/AppShell'
import { EmptyState, useToast, Modal } from '../../components/ui'
import { useAuthStore } from '../../store/auth'
import { SCHEDULING_V2 } from '../../constants/features'
import { usePreviewStore } from './schedule/previewStore'

const AVATAR_COLS = ['c1', 'c2', 'c3', 'c4', 'c5']
const NO_CHANGE = '__no_change__'

function initials(first: string, last: string) {
  return ((first?.[0] || '') + (last?.[0] || '')).toUpperCase()
}

export default function Clients() {
  const navigate = useNavigate()
  const { user } = useAuthStore()
  const isOwner = user?.role === 'business_owner'
  // Creating clients only needs the "Clients" edit permission (matches the backend's
  // require_tab("clients", "edit") check on POST /api/clients/) — so a coach/assistant
  // the owner has granted Edit for via Team > Permissions can add clients too, not just
  // the owner. CSV import creates clients too, so it needs the same Clients edit right
  // and is additionally owner/coach-only (backend: IsCoachOrAbove + require_tab("clients",
  // "edit")). Deleting a client stays owner-only (cascades invoices/deals/files, backend
  // hard-requires IsBusinessOwnerOrSuperuser for it).
  const canAddClients = isOwner || !!user?.tab_permissions?.clients?.edit
  const isCoachOrAbove = isOwner || user?.role === 'coach'
  const canImportClients = isCoachOrAbove && canAddClients
  const queryClient = useQueryClient()
  const { show: toast, el: toastEl } = useToast()
  const [search, setSearch] = useState('')
  // Scheduling v2 preview: clients set to "Only times you choose" (client page → Availability).
  const clientSched = usePreviewStore(s => s.clientSched)
  const [sortBy, setSortBy] = useState<'recent' | 'first_name' | 'last_name'>('recent')
  const [statusFilter, setStatusFilter] = useState<string>('all')
  const [selectedTag, setSelectedTag] = useState<string>('')
  const [tagDropdownOpen, setTagDropdownOpen] = useState(false)
  const [affiliationFilter, setAffiliationFilter] = useState<number | null>(null)
  const [affDropdownOpen, setAffDropdownOpen] = useState(false)
  const [affSearch, setAffSearch] = useState('')
  const [importing, setImporting] = useState(false)
  const [showFormatHelp, setShowFormatHelp] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; name: string } | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [importResult, setImportResult] = useState<{ created: number; skipped: number; errors: { row: number; error: string }[]; warnings: { row: number; warning: string }[]; extraColumns: string[] } | null>(null)
  const [importFatalError, setImportFatalError] = useState<string | null>(null)
  const PAGE_SIZE = 20
  const [page, setPage] = useState(1)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [bulkDeleteConfirm, setBulkDeleteConfirm] = useState(false)
  const [bulkDeleting, setBulkDeleting] = useState(false)
  const [bulkEditOpen, setBulkEditOpen] = useState(false)
  const [bulkEditStatus, setBulkEditStatus] = useState(NO_CHANGE)
  const [bulkEditLeadSource, setBulkEditLeadSource] = useState(NO_CHANGE)
  const [bulkEditPipeline, setBulkEditPipeline] = useState(NO_CHANGE)
  const [bulkEditTags, setBulkEditTags] = useState<string[]>([])
  const [bulkEditCommTags, setBulkEditCommTags] = useState<string[]>([])
  const [bulkEditing, setBulkEditing] = useState(false)

  // Changing a filter can shrink the result set below the page you were on (e.g. you're
  // on page 3 of "All" and switch to a status with only 1 page of results) — reset to
  // page 1 whenever the query itself changes, and clear selection so a bulk-delete can
  // never fire against rows that scrolled out of view without the user re-checking them.
  useEffect(() => { setPage(1) }, [search, statusFilter, selectedTag, affiliationFilter, sortBy])
  useEffect(() => { setSelectedIds(new Set()) }, [page, search, statusFilter, selectedTag, affiliationFilter, sortBy])

  const { data: statusConfigs = [] } = useQuery({
    queryKey: ['client-status-configs'],
    queryFn: () => settingsApi.getClientStatuses().then(r => r.data),
    staleTime: 0,
  })

  const { data: tagConfigs = [] } = useQuery({
    queryKey: ['client-tag-configs'],
    queryFn: () => settingsApi.getClientTags().then(r => r.data),
    staleTime: 0,
  })

  const { data: commTagConfigs = [] } = useQuery({
    queryKey: ['communication-tag-configs'],
    queryFn: () => settingsApi.getCommunicationTags().then(r => r.data),
    staleTime: 0,
  })

  const { data: leadSourceConfigs = [] } = useQuery({
    queryKey: ['lead-source-configs'],
    queryFn: () => settingsApi.getLeadSources().then(r => r.data),
    staleTime: 0,
  })

  const { data: affiliationConfigs = [] } = useQuery({
    queryKey: ['affiliation-configs'],
    queryFn: () => settingsApi.getAffiliations().then(r => r.data),
  })
  const affMap = useMemo(() => {
    const m: Record<number, any> = {}
    ;(affiliationConfigs as any[]).forEach(a => { m[a.id] = a })
    return m
  }, [affiliationConfigs])

  const { data: stageConfigs = [] } = useQuery({
    queryKey: ['pipeline-stage-configs'],
    queryFn: () => settingsApi.getPipelineStages().then(r => r.data),
    staleTime: 0,
  })
  const statusMap = useMemo(() => {
    const m: Record<string, any> = {}
    ;(statusConfigs as any[]).forEach(s => { m[s.label] = s })
    return m
  }, [statusConfigs])

  const tagMap = useMemo(() => {
    const m: Record<string, string> = {}
    ;(tagConfigs as any[]).forEach(t => { m[t.name] = t.color })
    return m
  }, [tagConfigs])

  const commTagMap = useMemo(() => {
    const m: Record<string, string> = {}
    ;(commTagConfigs as any[]).forEach(t => { m[t.name] = t.color })
    return m
  }, [commTagConfigs])

  const stageMap = useMemo(() => {
    const m: Record<string, any> = {}
    ;(stageConfigs as any[]).forEach(s => { m[s.slug] = s })
    return m
  }, [stageConfigs])

  async function handleExport() {
    const { data } = await clientsApi.exportCsv()
    const url = URL.createObjectURL(new Blob([data], { type: 'text/csv' }))
    const a = document.createElement('a')
    a.href = url; a.download = 'clients.csv'; a.click()
    URL.revokeObjectURL(url)
  }

  async function handleImport(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    e.target.value = ''
    setImporting(true)
    try {
      const fd = new FormData()
      fd.append('file', file)
      const { data } = await clientsApi.importCsv(fd)
      // Errors (e.g. duplicate name/email already in this workspace) and warnings
      // (e.g. a row with fewer columns than the header — likely a shifted/misaligned
      // source file) need their per-row description visible, not just a count — a
      // toast isn't enough room and disappears too fast to read a list of rows.
      // Also show the modal (instead of a bare toast) whenever nothing got created —
      // "Imported 0 clients" as a toast gives no clue whether that's because the file
      // was genuinely blank or because its columns didn't match at all.
      if (data.errors.length > 0 || data.warnings?.length > 0 || data.created === 0 || data.extra_columns?.length > 0) {
        setImportResult({
          created: data.created, skipped: data.skipped || 0,
          errors: data.errors, warnings: data.warnings || [],
          extraColumns: data.extra_columns || [],
        })
      } else {
        toast(`Imported ${data.created} client${data.created !== 1 ? 's' : ''}`, 'success')
      }
      queryClient.invalidateQueries({ queryKey: ['clients'] })
    } catch (e: any) {
      // Surface the backend's actual reason (e.g. "File must be UTF-8 encoded.") in a
      // popup instead of a generic toast — a vague "check the file format" message
      // doesn't tell you what's actually wrong or give you time to read it.
      const detail = e?.response?.data?.detail
      setImportFatalError(detail || 'Failed to import file. Please check that it\'s a valid CSV and try again.')
    } finally {
      setImporting(false)
    }
  }

  async function handleDelete() {
    if (!deleteTarget) return
    setDeleting(true)
    try {
      await clientsApi.delete(deleteTarget.id)
      queryClient.invalidateQueries({ queryKey: ['clients'] })
      toast('Client deleted')
      setDeleteTarget(null)
    } catch {
      toast('Failed to delete client', 'error')
    } finally {
      setDeleting(false)
    }
  }

  const { data, isLoading } = useQuery({
    queryKey: ['clients', search, statusFilter, selectedTag, sortBy, page, affiliationFilter],
    queryFn: () => clientsApi.list({
      search: search || undefined,
      status: statusFilter !== 'all' ? statusFilter : undefined,
      tag: selectedTag || undefined,
      affiliation: affiliationFilter ?? undefined,
      ordering: sortBy,
      page,
      page_size: PAGE_SIZE,
    }).then(r => r.data),
  })

  const clients: any[] = data?.results || data || []
  // DRF's paginated response's `count` is the true total across all pages (already
  // filtered — search/status/tag filters apply server-side before pagination, so this
  // is always "how many match the current filters", not the workspace-wide total).
  const totalCount: number = data?.count ?? clients.length
  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE))

  // Tag filter options come from the workspace's configured tags, not from scanning
  // whatever clients happen to be on the current page — otherwise this list would
  // shrink to just the ~20 tags visible on one page instead of every tag that exists.
  const allTags = useMemo(
    () => (tagConfigs as any[]).map(t => t.name).sort(),
    [tagConfigs]
  )
  const allCommTags = useMemo(
    () => (commTagConfigs as any[]).map(t => t.name).sort(),
    [commTagConfigs]
  )

  const pageIds = useMemo(() => clients.map((c: any) => c.id), [clients])
  const allOnPageSelected = pageIds.length > 0 && pageIds.every(id => selectedIds.has(id))
  const toggleSelectAllOnPage = () => {
    setSelectedIds(prev => {
      if (allOnPageSelected) return new Set()
      return new Set(pageIds)
    })
  }
  const toggleSelectOne = (id: string) => {
    setSelectedIds(prev => {
      const next = new Set(prev)
      next.has(id) ? next.delete(id) : next.add(id)
      return next
    })
  }

  async function handleBulkEdit() {
    const addTags = bulkEditTags.filter(t => t.trim())
    const addCommTags = bulkEditCommTags.filter(t => t.trim())
    const changingPipeline = bulkEditPipeline !== NO_CHANGE
    if (bulkEditStatus === NO_CHANGE && bulkEditLeadSource === NO_CHANGE && !changingPipeline
        && addTags.length === 0 && addCommTags.length === 0) return

    setBulkEditing(true)
    const ids = Array.from(selectedIds)
    const results = await Promise.allSettled(ids.map(async id => {
      const payload: Record<string, any> = {}
      if (bulkEditStatus !== NO_CHANGE) payload.status = bulkEditStatus
      if (bulkEditLeadSource !== NO_CHANGE) payload.lead_source = bulkEditLeadSource
      const current = clients.find((c: any) => c.id === id)
      if (addTags.length > 0) {
        // Additive, not a replace — a client keeps whatever tags it already had.
        // Falls back to just addTags if this client's current tags aren't in the
        // currently-loaded page (e.g. selection survived a filter change).
        const existing: string[] = current?.tags || []
        payload.tags = Array.from(new Set([...existing, ...addTags]))
      }
      if (addCommTags.length > 0) {
        const existing: string[] = current?.communication_tags || []
        payload.communication_tags = Array.from(new Set([...existing, ...addCommTags]))
      }
      if (Object.keys(payload).length > 0) {
        await clientsApi.patch(id, payload)
      }
      if (changingPipeline) {
        // Pipeline stage lives on a separate Deal record, not the Client — a client
        // isn't required to already have one, so this moves the existing deal if
        // there is one (pipeline_deal_id, annotated server-side) or creates one at
        // the chosen stage otherwise, same as picking a stage on a fresh CSV import row.
        // Uses the same advance() endpoint the board's "Move to X" button calls, not a
        // plain PATCH — patching `stage` directly skips Deal.advance_stage(), leaving
        // stage_changed_at stale and no StageHistory entry, which breaks the board's
        // "days in stage" tracking for that deal.
        if (current?.pipeline_deal_id) {
          await pipelineApi.advance(current.pipeline_deal_id, bulkEditPipeline)
        } else {
          await pipelineApi.create({ client: id, stage: bulkEditPipeline })
        }
      }
    }))
    const failed = results.filter(r => r.status === 'rejected').length
    queryClient.invalidateQueries({ queryKey: ['clients'] })
    if (changingPipeline) queryClient.invalidateQueries({ queryKey: ['pipeline'] })
    // The list query and a client's own detail page (ClientDetail.tsx, key ['client', id])
    // are cached separately — invalidating only 'clients' left the detail page showing
    // stale values (e.g. the old lead_source) until a hard refresh forced a refetch.
    ids.forEach(id => queryClient.invalidateQueries({ queryKey: ['client', id] }))
    setSelectedIds(new Set())
    setBulkEditOpen(false)
    setBulkEditStatus(NO_CHANGE)
    setBulkEditLeadSource(NO_CHANGE)
    setBulkEditPipeline(NO_CHANGE)
    setBulkEditTags([])
    setBulkEditCommTags([])
    setBulkEditing(false)
    if (failed > 0) {
      toast(`Updated ${ids.length - failed} of ${ids.length} clients — ${failed} failed`, 'error')
    } else {
      toast(`Updated ${ids.length} client${ids.length !== 1 ? 's' : ''}`)
    }
  }

  async function handleBulkDelete() {
    setBulkDeleting(true)
    const ids = Array.from(selectedIds)
    const results = await Promise.allSettled(ids.map(id => clientsApi.delete(id)))
    const failed = results.filter(r => r.status === 'rejected').length
    queryClient.invalidateQueries({ queryKey: ['clients'] })
    ids.forEach(id => queryClient.invalidateQueries({ queryKey: ['client', id] }))
    setSelectedIds(new Set())
    setBulkDeleteConfirm(false)
    setBulkDeleting(false)
    if (failed > 0) {
      toast(`Deleted ${ids.length - failed} of ${ids.length} clients — ${failed} failed`, 'error')
    } else {
      toast(`Deleted ${ids.length} client${ids.length !== 1 ? 's' : ''}`)
    }
  }

  return (
    <AppShell>
      {/* Header */}
      <div style={{ background: '#f7f4ef', borderBottom: '1px solid var(--border)', padding: '22px 36px 20px' }}>
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between' }}>
          <div>
            <div style={{ fontFamily: 'Cormorant Garamond, serif', fontSize: 28, fontWeight: 300, marginBottom: 4 }}>Clients</div>
            <div style={{ fontSize: 12, color: 'var(--muted)' }}>
              {totalCount === 0 ? (
                `0 ${statusFilter === 'all' ? 'clients' : statusFilter}`
              ) : (
                <>Showing <strong style={{ color: 'var(--ink)' }}>{(page - 1) * PAGE_SIZE + 1}–{Math.min(page * PAGE_SIZE, totalCount)}</strong> of <strong style={{ color: 'var(--ink)' }}>{totalCount}</strong> {statusFilter === 'all' ? 'clients' : statusFilter}</>
              )}
            </div>
          </div>
          <div style={{ display: 'flex', gap: 10 }}>
            <button className="btn btn-ghost" onClick={handleExport}>↓ Export CSV</button>
            {canImportClients && (
              <div style={{ position: 'relative', display: 'flex' }}>
                <button className="btn btn-ghost" onClick={() => fileInputRef.current?.click()} disabled={importing}>
                  {importing ? 'Importing…' : '↑ Import CSV'}
                </button>
                <button
                  type="button"
                  title="CSV format guide"
                  onClick={() => setShowFormatHelp(v => !v)}
                  style={{
                    background: 'none', border: '1px solid var(--border)', borderRadius: '50%',
                    width: 20, height: 20, marginLeft: 6, alignSelf: 'center', cursor: 'pointer',
                    fontSize: 11, color: 'var(--muted)', lineHeight: 1, padding: 0,
                  }}
                >ⓘ</button>
                <input ref={fileInputRef} type="file" accept=".csv" style={{ display: 'none' }} onChange={handleImport} />
                {showFormatHelp && (
                  <div style={{
                    position: 'absolute', top: '100%', right: 0, marginTop: 8, width: 320, zIndex: 20,
                    background: '#fff', border: '1px solid var(--border)', borderRadius: 8,
                    boxShadow: '0 4px 16px rgba(0,0,0,.12)', padding: 16, fontSize: 12.5, lineHeight: 1.7,
                  }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                      <strong style={{ fontSize: 12 }}>CSV format guide</strong>
                      <button type="button" onClick={() => setShowFormatHelp(false)}
                        style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--muted)', fontSize: 14, padding: 0 }}>×</button>
                    </div>

                    <div style={{ marginBottom: 10 }}>
                      Build in a spreadsheet app, export as <strong>.csv</strong>. Tip: <strong>↓ Export CSV</strong> first for a ready-made template.
                    </div>

                    <div style={{ fontSize: 10.5, fontWeight: 700, letterSpacing: '.06em', textTransform: 'uppercase', color: 'var(--muted)', marginBottom: 4 }}>
                      Columns
                    </div>
                    <div style={{ marginBottom: 10 }}>
                      <strong>Required:</strong> first_name, last_name, email_1<br />
                      <strong>Optional:</strong> email_2, phone_1/2, address fields, and more
                    </div>

                    <div style={{ fontSize: 10.5, fontWeight: 700, letterSpacing: '.06em', textTransform: 'uppercase', color: 'var(--muted)', marginBottom: 4 }}>
                      Field notes
                    </div>
                    <div><strong>birth_date:</strong> YYYY-MM-DD preferred</div>
                    <div><strong>client_tag / communication_tag:</strong> separate multiple with | or , ("tags" still works as an alias for client_tag)</div>
                    <div><strong>client_status:</strong> a label from Settings → Client Statuses ("status" still works as an alias)</div>
                    <div><strong>pipeline:</strong> a stage label from Settings → Pipeline — creates a deal at that stage; leave blank for no deal</div>
                    <div><strong>coach_email:</strong> must match a coach in this workspace, else defaults to the workspace owner</div>
                  </div>
                )}
              </div>
            )}
            {canAddClients && (
              <button className="btn btn-dark" onClick={() => navigate('/clients/new')}>+ New Client</button>
            )}
          </div>
        </div>
      </div>

      <div className="page-body">
        {/* Toolbar */}
        <div className="toolbar" style={{ flexWrap: 'wrap', gap: 8 }}>
          <div className="search-box" style={{ flex: '1 1 220px', minWidth: 180 }}>
            <span className="search-icon">⌕</span>
            <input
              placeholder="Search by name, email, company…"
              value={search}
              onChange={e => setSearch(e.target.value)}
            />
          </div>

          {/* Status filters */}
          <button
            className={`filter-pill${statusFilter === 'all' ? ' active' : ''}`}
            onClick={() => setStatusFilter('all')}
          >All</button>
          {(statusConfigs as any[]).map((s: any) => (
            <button
              key={s.label}
              className={`filter-pill${statusFilter === s.label ? ' active' : ''}`}
              onClick={() => setStatusFilter(s.label)}
              style={statusFilter === s.label
                ? { background: s.color + '18', borderColor: s.color, color: s.color }
                : {}}
            >
              <span style={{ display: 'inline-block', width: 7, height: 7, borderRadius: '50%', background: s.color, marginRight: 5, verticalAlign: 'middle' }} />
              {s.label}
            </button>
          ))}

          {/* Tag filter dropdown */}
          <div style={{ position: 'relative' }}>
            <button
              className={`filter-pill${selectedTag ? ' active' : ''}`}
              onClick={() => setTagDropdownOpen(o => !o)}
              style={{ display: 'flex', alignItems: 'center', gap: 5 }}
            >
              {selectedTag ? selectedTag : 'All Tags'}
              {selectedTag
                ? <span onClick={e => { e.stopPropagation(); setSelectedTag(''); setTagDropdownOpen(false) }}
                    style={{ fontWeight: 700, fontSize: 14, lineHeight: 1, marginLeft: 2 }}>×</span>
                : <span style={{ fontSize: 10, opacity: 0.6 }}>▾</span>
              }
            </button>
            {tagDropdownOpen && (
              <>
                <div
                  style={{ position: 'fixed', inset: 0, zIndex: 99 }}
                  onClick={() => setTagDropdownOpen(false)}
                />
                <div style={{
                  position: 'absolute', top: '100%', left: 0, zIndex: 100,
                  background: 'var(--white)', border: '1px solid var(--border)',
                  boxShadow: 'var(--shadow-lg)', minWidth: 160, marginTop: 4,
                  maxHeight: 240, overflowY: 'auto',
                }}>
                  <button
                    onClick={() => { setSelectedTag(''); setTagDropdownOpen(false) }}
                    style={{
                      width: '100%', padding: '9px 14px', textAlign: 'left', background: !selectedTag ? 'var(--paper)' : 'none',
                      border: 'none', cursor: 'pointer', fontSize: 12, fontFamily: "'DM Sans', sans-serif",
                      color: 'var(--ink)', borderBottom: '1px solid var(--border)',
                    }}
                  >All Tags</button>
                  {allTags.length === 0 && (
                    <div style={{ padding: '9px 14px', fontSize: 12, color: 'var(--muted)' }}>No tags</div>
                  )}
                  {allTags.map(tag => (
                    <button
                      key={tag}
                      onClick={() => { setSelectedTag(tag); setTagDropdownOpen(false) }}
                      style={{
                        width: '100%', padding: '9px 14px', textAlign: 'left',
                        background: selectedTag === tag ? 'var(--paper)' : 'none',
                        border: 'none', cursor: 'pointer', fontSize: 12,
                        fontFamily: "'DM Sans', sans-serif", color: 'var(--ink)',
                        borderBottom: '1px solid var(--border)',
                      }}
                    >{tag}</button>
                  ))}
                </div>
              </>
            )}
          </div>

          {/* Affiliation filter — searchable once the list is long (Settings → Affiliation) */}
          {(affiliationConfigs as any[]).length > 0 && (
            <div style={{ position: 'relative' }}>
              <button
                className={`filter-pill${affiliationFilter ? ' active' : ''}`}
                onClick={() => setAffDropdownOpen(o => !o)}
                style={{ display: 'flex', alignItems: 'center', gap: 5 }}
              >
                {affiliationFilter && affMap[affiliationFilter]
                  ? <><span style={{ width: 7, height: 7, borderRadius: '50%', background: affMap[affiliationFilter].color }} />{affMap[affiliationFilter].name}</>
                  : 'All Affiliations'}
                {affiliationFilter
                  ? <span onClick={e => { e.stopPropagation(); setAffiliationFilter(null); setAffDropdownOpen(false) }}
                      style={{ fontWeight: 700, fontSize: 14, lineHeight: 1, marginLeft: 2 }}>×</span>
                  : <span style={{ fontSize: 10, opacity: 0.6 }}>▾</span>}
              </button>
              {affDropdownOpen && (
                <>
                  <div style={{ position: 'fixed', inset: 0, zIndex: 99 }} onClick={() => { setAffDropdownOpen(false); setAffSearch('') }} />
                  <div style={{
                    position: 'absolute', top: '100%', left: 0, zIndex: 100,
                    background: 'var(--white)', border: '1px solid var(--border)',
                    boxShadow: 'var(--shadow-lg)', minWidth: 200, marginTop: 4,
                    maxHeight: 280, overflowY: 'auto',
                  }}>
                    {(affiliationConfigs as any[]).length > 6 && (
                      <div style={{ padding: 8, borderBottom: '1px solid var(--border)', position: 'sticky', top: 0, background: 'var(--white)' }}>
                        <input className="finput" autoFocus placeholder="Search affiliations…" value={affSearch}
                          onChange={e => setAffSearch(e.target.value)} style={{ marginBottom: 0, fontSize: 12 }} />
                      </div>
                    )}
                    <button
                      onClick={() => { setAffiliationFilter(null); setAffDropdownOpen(false); setAffSearch('') }}
                      style={{
                        width: '100%', padding: '9px 14px', textAlign: 'left', background: !affiliationFilter ? 'var(--paper)' : 'none',
                        border: 'none', cursor: 'pointer', fontSize: 12, fontFamily: "'DM Sans', sans-serif",
                        color: 'var(--ink)', borderBottom: '1px solid var(--border)',
                      }}
                    >All Affiliations</button>
                    {(affiliationConfigs as any[])
                      .filter(a => a.name.toLowerCase().includes(affSearch.trim().toLowerCase()))
                      .map(a => (
                        <button
                          key={a.id}
                          onClick={() => { setAffiliationFilter(a.id); setAffDropdownOpen(false); setAffSearch('') }}
                          style={{
                            width: '100%', padding: '9px 14px', textAlign: 'left', display: 'flex', alignItems: 'center', gap: 8,
                            background: affiliationFilter === a.id ? 'var(--paper)' : 'none',
                            border: 'none', cursor: 'pointer', fontSize: 12,
                            fontFamily: "'DM Sans', sans-serif", color: 'var(--ink)',
                            borderBottom: '1px solid var(--border)',
                          }}
                        ><span style={{ width: 8, height: 8, borderRadius: '50%', background: a.color, flexShrink: 0 }} />{a.name}</button>
                      ))}
                  </div>
                </>
              )}
            </div>
          )}

          {/* Sort order */}
          <select
            className="fselect"
            value={sortBy}
            onChange={e => setSortBy(e.target.value as 'recent' | 'first_name' | 'last_name')}
            title="Sort by"
            style={{ width: 'auto', marginBottom: 0, fontSize: 12, padding: '6px 10px' }}
          >
            <option value="recent">Sort: Recently Viewed</option>
            <option value="last_name">Sort: Last Name</option>
            <option value="first_name">Sort: First Name</option>
          </select>
        </div>

        {/* Active tag badge */}
        {selectedTag && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 14 }}>
            <span style={{ fontSize: 12, color: 'var(--muted)' }}>Filtered by tag:</span>
            <span className="tag" style={{ cursor: 'pointer' }} onClick={() => setSelectedTag('')}>
              {selectedTag} ×
            </span>
          </div>
        )}

        {isOwner && selectedIds.size > 0 && (
          <div style={{
            display: 'flex', alignItems: 'center', justifyContent: 'space-between',
            background: '#f7f4ef', border: '1px solid var(--border)', borderRadius: 8,
            padding: '8px 14px', marginBottom: 12,
          }}>
            <span style={{ fontSize: 13, color: 'var(--ink)' }}>{selectedIds.size} selected</span>
            <div style={{ display: 'flex', gap: 8 }}>
              <button className="btn btn-outline btn-sm" onClick={() => setSelectedIds(new Set())}>Clear</button>
              <button className="btn btn-dark btn-sm" onClick={() => setBulkEditOpen(true)}>Edit Selected</button>
              <button
                className="btn btn-sm"
                onClick={() => setBulkDeleteConfirm(true)}
                style={{ background: '#c0392b', color: '#fff', border: 'none' }}
              >Delete Selected</button>
            </div>
          </div>
        )}

        {isLoading ? (
          <div style={{ textAlign: 'center', padding: 60, color: 'var(--muted)' }}>Loading clients…</div>
        ) : clients.length === 0 ? (
          <EmptyState icon="◉" title="No clients found" message={
            selectedTag || search ? 'Try adjusting your search or filters' : 'Add your first client to get started'
          } action={
            canAddClients && !selectedTag && !search
              ? <button className="btn btn-dark" onClick={() => navigate('/clients/new')}>+ New Client</button>
              : undefined
          } />
        ) : (
          <table className="tbl">
            <thead>
              <tr>
                {isOwner && (
                  <th style={{ width: 32 }}>
                    <input
                      type="checkbox"
                      checked={allOnPageSelected}
                      onChange={toggleSelectAllOnPage}
                      title="Select all on this page"
                      style={{ width: 14, height: 14, cursor: 'pointer', accentColor: 'var(--gold)' }}
                    />
                  </th>
                )}
                {/* Fixed widths for the narrow columns so Client takes the slack — otherwise
                    the browser spreads spare width evenly and "View →" / ✕ drift apart. */}
                <th>Client</th>
                <th style={{ width: 120 }}>Status</th>
                <th style={{ width: 170 }}>Affiliations</th>
                <th style={{ width: 160 }}>Tags</th>
                <th style={{ width: 180 }}>Communication Tags</th>
                <th style={{ width: 150 }}>Coach</th>
                <th style={{ width: 72 }}></th>
                {isOwner && <th style={{ width: 40 }}></th>}
              </tr>
            </thead>
            <tbody>
              {clients.map((c: any, i: number) => {
                // Every configured status gets a faint row tint in its own color, not just
                // Archive/Inactive — makes a client's status scannable at a glance down the
                // whole list without needing to read the Client Status column text.
                const rowStatusColor = statusMap[c.status]?.color
                return (
                <tr key={c.id} onClick={() => navigate(`/clients/${c.id}`)}
                  style={{ background: rowStatusColor ? rowStatusColor + '12' : undefined }}>
                  {isOwner && (
                    <td onClick={e => e.stopPropagation()}>
                      <input
                        type="checkbox"
                        checked={selectedIds.has(c.id)}
                        onChange={() => toggleSelectOne(c.id)}
                        style={{ width: 14, height: 14, cursor: 'pointer', accentColor: 'var(--gold)' }}
                      />
                    </td>
                  )}
                  <td>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                      <div className={`avatar ${AVATAR_COLS[i % 5]}`}>
                        {initials(c.first_name, c.last_name)}
                      </div>
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <span style={{ fontWeight: 600, fontSize: 13 }}>{c.first_name} {c.last_name}</span>
                          {c.portal_access && <span className="pill pill-blue">Portal</span>}
                          {SCHEDULING_V2 && clientSched[c.id]?.mode === 'own' && <span className="pill pill-gold" title="Picks only from times set for this client">Own times</span>}
                        </div>
                        <div style={{ fontSize: 11, color: 'var(--muted)' }}>
                          {c.company
                            ? `${c.company}${c.job_title ? ' · ' + c.job_title : ''}`
                            : c.email}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td>
                    {c.status ? (() => {
                      const color = statusMap[c.status]?.color || '#6b7280'
                      return (
                        <span style={{
                          display: 'inline-block', fontSize: 11, fontWeight: 600, whiteSpace: 'nowrap',
                          padding: '2px 10px', borderRadius: 12,
                          background: color + '18', color, border: `1px solid ${color}30`,
                        }}>{c.status}</span>
                      )
                    })() : (
                      <span style={{ fontSize: 12, color: 'var(--muted)' }}>—</span>
                    )}
                  </td>
                  <td>
                    {/* Up to 2 shown, the rest as "+N" (full list on hover) */}
                    {(() => {
                      const list = (c.affiliations || []).map((id: number) => affMap[id]).filter(Boolean)
                      if (list.length === 0) return <span style={{ fontSize: 12, color: 'var(--muted)' }}>—</span>
                      return (
                        <div title={list.map((a: any) => a.name).join(', ')} style={{ display: 'flex', flexWrap: 'wrap', gap: 4, alignItems: 'center' }}>
                          {list.slice(0, 2).map((a: any) => (
                            <span key={a.id} style={{
                              display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 11, fontWeight: 600,
                              padding: '2px 8px', borderRadius: 10, background: a.color + '18', color: a.color,
                              border: `1px solid ${a.color}30`, whiteSpace: 'nowrap',
                            }}>{a.name}</span>
                          ))}
                          {list.length > 2 && <span style={{ fontSize: 11, color: 'var(--muted)' }}>+{list.length - 2}</span>}
                        </div>
                      )
                    })()}
                  </td>
                  <td>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                      {(c.tags || []).map((t: string) => {
                        const color = tagMap[t]
                        return color ? (
                          <span
                            key={t}
                            onClick={e => { e.stopPropagation(); setSelectedTag(selectedTag === t ? '' : t) }}
                            style={{
                              cursor: 'pointer', fontSize: 11, fontWeight: 600,
                              padding: '2px 8px', borderRadius: 10,
                              background: color + '20', color,
                              border: `1px solid ${color}${selectedTag === t ? 'cc' : '40'}`,
                              outline: selectedTag === t ? `2px solid ${color}60` : 'none',
                            }}
                          >{t}</span>
                        ) : (
                          <span
                            key={t}
                            className={`tag${selectedTag === t ? ' active' : ''}`}
                            style={{ cursor: 'pointer' }}
                            onClick={e => { e.stopPropagation(); setSelectedTag(selectedTag === t ? '' : t) }}
                          >{t}</span>
                        )
                      })}
                    </div>
                  </td>
                  <td>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                      {(c.communication_tags || []).map((t: string) => {
                        const color = commTagMap[t]
                        return color ? (
                          <span key={t} style={{
                            fontSize: 11, fontWeight: 600, padding: '2px 8px', borderRadius: 10,
                            background: color + '20', color, border: `1px solid ${color}40`,
                          }}>{t}</span>
                        ) : <span key={t} className="tag">{t}</span>
                      })}
                    </div>
                  </td>
                  <td style={{ fontSize: 13, color: 'var(--muted)' }}>
                    {c.coach_name || '—'}
                  </td>
                  <td style={{ color: 'var(--gold)', fontSize: 12, fontWeight: 500, whiteSpace: 'nowrap', textAlign: 'right' }}>View →</td>
                  {isOwner && (
                    <td onClick={e => e.stopPropagation()}>
                      <button
                        title="Delete client"
                        onClick={() => setDeleteTarget({ id: c.id, name: `${c.first_name} ${c.last_name}` })}
                        style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#b5afa6', fontSize: 14, padding: 4 }}
                        onMouseEnter={e => (e.currentTarget.style.color = '#c0392b')}
                        onMouseLeave={e => (e.currentTarget.style.color = '#b5afa6')}
                      >✕</button>
                    </td>
                  )}
                </tr>
              )})}
            </tbody>
          </table>
        )}

        {!isLoading && clients.length > 0 && totalPages > 1 && (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 14 }}>
            <span style={{ fontSize: 12, color: 'var(--muted)' }}>
              Showing {(page - 1) * PAGE_SIZE + 1}–{Math.min(page * PAGE_SIZE, totalCount)} of {totalCount} · Page {page} of {totalPages}
            </span>
            <div style={{ display: 'flex', gap: 8 }}>
              <button className="btn btn-outline btn-sm" onClick={() => setPage(p => Math.max(1, p - 1))} disabled={page <= 1}>
                ← Prev
              </button>
              <button className="btn btn-outline btn-sm" onClick={() => setPage(p => Math.min(totalPages, p + 1))} disabled={page >= totalPages}>
                Next →
              </button>
            </div>
          </div>
        )}
      </div>

      {bulkDeleteConfirm && (
        <Modal title="Delete Clients" onClose={() => !bulkDeleting && setBulkDeleteConfirm(false)}>
          <div style={{ padding: '4px 0 20px', fontSize: 14, color: 'var(--ink)', lineHeight: 1.6 }}>
            Permanently delete <strong>{selectedIds.size} client{selectedIds.size !== 1 ? 's' : ''}</strong>? This cannot be undone — all their sessions, notes, invoices, pipeline deals, and files will be removed too.
          </div>
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
            <button className="btn btn-outline btn-sm" onClick={() => setBulkDeleteConfirm(false)} disabled={bulkDeleting}>Cancel</button>
            <button
              className="btn btn-sm"
              onClick={handleBulkDelete}
              disabled={bulkDeleting}
              style={{ background: '#c0392b', color: '#fff', border: 'none' }}
            >{bulkDeleting ? 'Deleting…' : `Delete ${selectedIds.size} Client${selectedIds.size !== 1 ? 's' : ''}`}</button>
          </div>
        </Modal>
      )}

      {bulkEditOpen && (
        <Modal title="Edit Selected Clients" onClose={() => !bulkEditing && setBulkEditOpen(false)}>
          <div style={{ padding: '4px 0 20px', fontSize: 13, color: 'var(--muted)', lineHeight: 1.6 }}>
            Applies to <strong style={{ color: 'var(--ink)' }}>{selectedIds.size} client{selectedIds.size !== 1 ? 's' : ''}</strong>.
            Leave a field on "No change" to skip it.
          </div>
          <div className="fgroup">
            <label className="flabel">Client Status</label>
            <select className="fselect" value={bulkEditStatus} onChange={e => setBulkEditStatus(e.target.value)}>
              <option value={NO_CHANGE}>— No change —</option>
              {(statusConfigs as any[]).map((s: any) => (
                <option key={s.label} value={s.label}>{s.label}</option>
              ))}
            </select>
          </div>
          <div className="fgroup">
            <label className="flabel">Pipeline Status</label>
            <select className="fselect" value={bulkEditPipeline} onChange={e => setBulkEditPipeline(e.target.value)}>
              <option value={NO_CHANGE}>— No change —</option>
              {(stageConfigs as any[]).map((s: any) => (
                <option key={s.slug} value={s.slug}>{s.label}</option>
              ))}
            </select>
            <div style={{ fontSize: 11.5, color: 'var(--muted)', marginTop: 6 }}>
              Moves each client's existing deal to this stage, or creates one if they don't have a deal yet.
            </div>
          </div>
          <div className="fgroup">
            <label className="flabel">Lead Source</label>
            <select className="fselect" value={bulkEditLeadSource} onChange={e => setBulkEditLeadSource(e.target.value)}>
              <option value={NO_CHANGE}>— No change —</option>
              {(leadSourceConfigs as any[]).map((s: any) => (
                <option key={s.label} value={s.label}>{s.label.charAt(0).toUpperCase() + s.label.slice(1)}</option>
              ))}
            </select>
          </div>
          <div className="fgroup">
            <label className="flabel">Add Tags</label>
            {allTags.length === 0 ? (
              <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>
                No tags configured yet — add some under Settings → Tags first.
              </div>
            ) : (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {allTags.map((t: string) => {
                  const active = bulkEditTags.includes(t)
                  const color = tagMap[t] || 'var(--muted)'
                  return (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setBulkEditTags(prev => active ? prev.filter(x => x !== t) : [...prev, t])}
                      style={{
                        fontSize: 12, padding: '5px 12px', borderRadius: 20, cursor: 'pointer',
                        border: `1px solid ${color}${active ? 'cc' : '40'}`,
                        background: active ? `${color}1f` : 'transparent',
                        color: active ? color : 'var(--ink)',
                        fontWeight: active ? 600 : 400,
                      }}
                    >{t}</button>
                  )
                })}
              </div>
            )}
            <div style={{ fontSize: 11.5, color: 'var(--muted)', marginTop: 6 }}>
              Adds to each client's existing tags — doesn't remove any.
            </div>
          </div>
          <div className="fgroup">
            <label className="flabel">Add Communication Tags</label>
            {allCommTags.length === 0 ? (
              <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>
                No tags configured yet — add some under Settings → Tags first.
              </div>
            ) : (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {allCommTags.map((t: string) => {
                  const active = bulkEditCommTags.includes(t)
                  const color = commTagMap[t] || 'var(--muted)'
                  return (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setBulkEditCommTags(prev => active ? prev.filter(x => x !== t) : [...prev, t])}
                      style={{
                        fontSize: 12, padding: '5px 12px', borderRadius: 20, cursor: 'pointer',
                        border: `1px solid ${color}${active ? 'cc' : '40'}`,
                        background: active ? `${color}1f` : 'transparent',
                        color: active ? color : 'var(--ink)',
                        fontWeight: active ? 600 : 400,
                      }}
                    >{t}</button>
                  )
                })}
              </div>
            )}
            <div style={{ fontSize: 11.5, color: 'var(--muted)', marginTop: 6 }}>
              Adds to each client's existing communication tags — doesn't remove any.
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 8 }}>
            <button className="btn btn-outline btn-sm" onClick={() => setBulkEditOpen(false)} disabled={bulkEditing}>Cancel</button>
            <button
              className="btn btn-dark btn-sm"
              onClick={handleBulkEdit}
              disabled={bulkEditing || (bulkEditStatus === NO_CHANGE && bulkEditLeadSource === NO_CHANGE && bulkEditPipeline === NO_CHANGE && bulkEditTags.length === 0 && bulkEditCommTags.length === 0)}
            >{bulkEditing ? 'Updating…' : `Update ${selectedIds.size} Client${selectedIds.size !== 1 ? 's' : ''}`}</button>
          </div>
        </Modal>
      )}

      {deleteTarget && (
        <Modal title="Delete Client" onClose={() => !deleting && setDeleteTarget(null)}>
          <div style={{ padding: '4px 0 20px', fontSize: 14, color: 'var(--ink)', lineHeight: 1.6 }}>
            Permanently delete <strong>{deleteTarget.name}</strong>? This cannot be undone — all their sessions, notes, invoices, pipeline deals, and files will be removed.
          </div>
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
            <button className="btn btn-outline btn-sm" onClick={() => setDeleteTarget(null)} disabled={deleting}>Cancel</button>
            <button
              className="btn btn-sm"
              onClick={handleDelete}
              disabled={deleting}
              style={{ background: '#c0392b', color: '#fff', border: 'none' }}
            >{deleting ? 'Deleting…' : 'Delete Client'}</button>
          </div>
        </Modal>
      )}

      {importResult && (
        <Modal title="Import Results" onClose={() => setImportResult(null)}>
          <div style={{ padding: '4px 0 16px', fontSize: 14, color: 'var(--ink)', lineHeight: 1.6 }}>
            Imported <strong>{importResult.created}</strong> new client{importResult.created !== 1 ? 's' : ''}.
            {importResult.errors.length > 0 && (
              <> <strong style={{ color: '#c0392b' }}>{importResult.errors.length}</strong> row{importResult.errors.length !== 1 ? 's' : ''} skipped.</>
            )}
            {importResult.warnings.length > 0 && (
              <> <strong style={{ color: '#b8860b' }}>{importResult.warnings.length}</strong> row{importResult.warnings.length !== 1 ? 's' : ''} flagged for review.</>
            )}
            {importResult.created === 0 && importResult.errors.length === 0 && importResult.skipped > 0 && (
              <> All <strong>{importResult.skipped}</strong> row{importResult.skipped !== 1 ? 's were' : ' was'} blank (no name or email) and skipped — double-check this file has data below its header row.</>
            )}
          </div>
          {importResult.extraColumns.length > 0 && (
            <div style={{ fontSize: 12, color: 'var(--muted)', background: '#f7f5f2', border: '1px solid var(--border)', borderRadius: 6, padding: '8px 12px', marginBottom: 16 }}>
              <strong>Ignored column{importResult.extraColumns.length !== 1 ? 's' : ''}</strong> (not part of the expected format, so left out): {importResult.extraColumns.join(', ')}
            </div>
          )}
          {importResult.errors.length > 0 && (
            <>
              <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: '.06em', textTransform: 'uppercase', color: '#c0392b', marginBottom: 6 }}>Skipped</div>
              <div style={{ maxHeight: 220, overflowY: 'auto', border: '1px solid var(--border)', borderRadius: 6, marginBottom: importResult.warnings.length > 0 ? 16 : 0 }}>
                {importResult.errors.map((e, i) => (
                  <div key={i} style={{
                    padding: '8px 12px', fontSize: 13, color: 'var(--ink)',
                    borderBottom: i < importResult.errors.length - 1 ? '1px solid var(--border)' : 'none',
                  }}>
                    <span style={{ color: 'var(--muted)', fontWeight: 600, marginRight: 6 }}>Row {e.row}:</span>
                    {e.error}
                  </div>
                ))}
              </div>
            </>
          )}
          {importResult.warnings.length > 0 && (
            <>
              <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: '.06em', textTransform: 'uppercase', color: '#b8860b', marginBottom: 6 }}>Imported, but check these</div>
              <div style={{ maxHeight: 220, overflowY: 'auto', border: '1px solid #f0dca0', background: '#fffbf0', borderRadius: 6 }}>
                {importResult.warnings.map((w, i) => (
                  <div key={i} style={{
                    padding: '8px 12px', fontSize: 13, color: 'var(--ink)',
                    borderBottom: i < importResult.warnings.length - 1 ? '1px solid #f0dca0' : 'none',
                  }}>
                    <span style={{ color: '#b8860b', fontWeight: 600, marginRight: 6 }}>Row {w.row}:</span>
                    {w.warning}
                  </div>
                ))}
              </div>
            </>
          )}
          <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 16 }}>
            <button className="btn btn-dark btn-sm" onClick={() => setImportResult(null)}>Done</button>
          </div>
        </Modal>
      )}

      {importFatalError && (
        <Modal title="Import Failed" onClose={() => setImportFatalError(null)}>
          <div style={{ padding: '4px 0 20px', fontSize: 14, color: 'var(--ink)', lineHeight: 1.6 }}>
            {importFatalError}
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <button className="btn btn-dark btn-sm" onClick={() => setImportFatalError(null)}>Close</button>
          </div>
        </Modal>
      )}

      {toastEl}
    </AppShell>
  )
}
