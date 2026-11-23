# Change Log — 2026-11-22

After the 2026-11-18 log. **Not deployed yet.** No database changes (no migrations).

| Part | Change |
|---|---|
| **A** | Client affiliations: a dropdown on New Client and Edit client; Affiliations column and filter on the Clients list |

---

# Part A — Client affiliations: dropdown, list column, filter

## What was wrong
- **Edit client** showed every affiliation as a clickable pill. Fine with 2, but with 10+ the
  pills wrap into several rows and are hard to scan.
- **New Client** had no Affiliations field, so affiliations could only be set after creating
  the client.
- The **Clients list** didn't show affiliations and couldn't be filtered by them.

## Change
- **One shared dropdown** (`frontend/src/components/AffiliationPicker.tsx`), used on **Edit client**
  and **New Client** (new field below LinkedIn):
  - closed: the chosen affiliations as small coloured pills, each with ×; "Select
    affiliations…" when none;
  - open: a scrolling checkbox list with colour dots; a **search box** appears once there are
    more than 6 affiliations;
  - no affiliations set up: says to add them in Settings → Affiliation.
- **Clients list:**
  - **Affiliations** column replaces **Pipeline**: up to 2 pills, then "+N" (hover shows all).
    Pipeline stays on the client page and in Bulk edit → Pipeline Status.
  - New **"All Affiliations"** filter next to "All Tags" (searchable when more than 6), combined
    with the status tabs, tags, search and sort; clears the row selection like the other filters.
    Shown only when the workspace has affiliations.
- **Backend** (`apps/clients/serializers.py`, `apps/clients/views.py`):
  - the client list returns each client's `affiliations` (ids), loaded with one prefetch query;
  - `GET /api/clients/?affiliation=<id>` filters by one affiliation, limited to the workspace (an
    id from another workspace returns nothing; a non-number is ignored);
  - in the list serializer `affiliations` is **read-only** — `test_tenant_isolation.py`'s guard
    flagged it as a writable link without workspace scoping. Writes still go through the client
    form (`ClientDetailSerializer`), whose link is workspace-scoped, so New Client refuses another
    workspace's affiliation.

## Tests
- New `test_client_affiliations.py::test_create_with_affiliations_list_column_and_filter`: create
  with affiliations, another workspace's affiliation refused, list returns them, filter works and
  never crosses workspaces.
- Full suite **115 passing**; `npx tsc --noEmit` clean.

---

## Deploy
- Backend **and** frontend rebuild: `make deploy-plan`, then `make deploy-safe`. No migrations, so
  no RDS snapshot prompt from this change.

## Post-deploy checks
1. `make health` → HEALTHY.
2. Clients → **New Client**: Affiliations dropdown below LinkedIn; pick two, save; the client page
   shows them.
3. Clients list: **Affiliations** column; **All Affiliations** filter shows only matching clients.
