# Change Log — 2026-11-22

After the 2026-11-18 log. **Not deployed yet.** No database changes (no migrations).

| Part | Change |
|---|---|
| **A** | Client affiliations: a dropdown on New Client and Edit client; Affiliations column and filter on the Clients list |
| **B** | New Client becomes a 3-step wizard and Edit client uses the same Contact / Details / Setup layout; tags, communication tags and affiliations are searchable dropdowns; Overview's Invoices box removed |

---

# Part A — Client affiliations: dropdown, list column, filter

## What was wrong
- **Edit client** showed every affiliation as a clickable pill. Fine with 2, but with 10+ the
  pills wrap into several rows and are hard to scan.
- **New Client** had no Affiliations field, so affiliations could only be set after creating
  the client.
- The **Clients list** didn't show affiliations and couldn't be filtered by them.

## Change
- **One shared dropdown** (first `AffiliationPicker.tsx`, generalised in Part B to `MultiSelect.tsx`), used on **Edit client**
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

# Part B — New Client wizard, matching Edit client; dropdowns for tags and affiliations

## What was wrong
The New Client page showed 26 fields in one long column on a narrow card, with Create only at
the top and bottom. Tags were one pill per tag, which doesn't scale as owners add more in
Settings. Mock-up reviewed first (design canvas "New Client Wizard").

## Change
- **New Client = 3 steps** (`pages/coach/NewClient.tsx`), with a progress bar (click a step to go
  back) and a live **Summary** panel beside the form (moves below it on a narrow screen):
  - **① Contact** (only required step): first name, last name, email (checked as you go).
    Phone is optional; extension and type, a second email and a second phone are behind
    "+ Extension & type", "+ Another email", "+ Another phone".
  - **② Details** (optional): job title, company, website, LinkedIn; street, apt/suite, city,
    state, zip; birth date.
  - **③ Setup** (defaults set): client status, assign coach, lead source (+ "Please specify"
    for Other, + "Referred by" for Referral), affiliations, client tags, communication tags,
    notes, "Also create a pipeline deal".
  - **Create now** from steps 1–2 once step 1 is valid; missing name/email jumps back to step 1
    with a message under each field.
  - **After creating:** "<name> was added" with next steps — Invite to client portal (workspace
    owner only; sends the real invite), Schedule first session (opens the client page with the
    schedule form open), Open client profile, Add another client.
  - Every field of the old form is kept; the payload sent to the API is unchanged.
- **Dropdowns for Settings-managed lists** — new `components/MultiSelect.tsx` (replaces
  `AffiliationPicker.tsx`), used for **affiliations, client tags and communication tags** on New
  Client **and** Edit client:
  - options come live from Settings, so entries the owner adds appear without code changes;
    a search box appears once there are more than 6;
  - a value whose entry was deleted in Settings stays shown (grey) so it can still be removed;
  - **"+ Create '…'"** adds a new tag from the search text — **workspace owner only**. The Edit
    form's old "New tag name + Add" boxes showed to everyone, but the Settings API only lets the
    owner create tags, so a coach's click failed silently.
  - Client status and lead source stay single-choice dropdowns, so they scale too.
- **Edit client = same layout as New Client** (client page → Edit): the same **Contact /
  Details / Setup** bar (shared `components/StepBar.tsx`) and the same field arrangement; every
  step can be opened in any order and **Save** saves all of them. The second email/phone and
  extension/type rows show when the client has them, or via the same "+" links. Missing first
  name, last name or a valid email jumps back to Contact with a message under the field
  (previously nothing was checked before sending).
- **Layout polish (New Client and Edit):** Setup is a two-column grid — Status | Coach, Lead
  source | Affiliations, Client tags | Communication tags, Notes full width; "Please specify"
  (Other) and "Referred by" (Referral) sit under the lead-source dropdown so rows stay paired.
  The dropdowns are the same height as the other inputs (smaller chips). Edit drops the
  "(optional)" labels and the duplicate Cancel/Save in its bottom bar (Back/Next there; Cancel/Save
  in the card header). On the client Overview, affiliations show as small pills like tags.
- **Contact step (New Client and Edit), shared `components/ContactFields.tsx`:** First | Last
  name, then **emails on the left and phones on the right** (half width each, no full-width email
  row). Phone 1 always shows its extension and type in the same row. "+ Add second email" /
  "+ Add second phone" under each column, × removes (and clears) it; open already when the client
  has one. While editing, Cancel/Save appear only on the Client Details card, not also in the page
  header.
- **Overview:** the **Invoices** box under Client Details is removed (with its "+ New"); invoices
  stay on the client's **Invoices** tab and in Engagement History.
- **Client page:** `?schedule=1` opens the Schedule Session form once the client has loaded.

## Tests
- No backend change; client tests (affiliations, URL fields, tenant isolation, list sort): 29
  passing. `npx tsc --noEmit` clean; the dev server compiles all three files.
- **Not click-tested in a browser** — walk through it locally before deploying (checks below).

---

## Deploy
- Backend **and** frontend rebuild: `make deploy-plan`, then `make deploy-safe`. No migrations, so
  no RDS snapshot prompt from this change.

## Post-deploy checks
1. `make health` → HEALTHY.
2. Clients → **New Client** → step ③ Setup: Affiliations dropdown; pick two, create; the client
   page shows them.
3. Clients list: **Affiliations** column; **All Affiliations** filter shows only matching clients.
4. New Client wizard: Next without a name shows the errors; "Create now" on step 1 works; the
   Summary fills in; after creating, the four next-step buttons work.
5. Edit client: the Contact / Details / Setup bar; change a field on each step, Save once → all
   saved. Clear the email and Save → back on Contact with the error. Tags and affiliations are
   dropdowns; as owner, a new tag name → "+ Create" adds and selects it; as a coach there's no
   "+ Create".
6. Client Overview: no Invoices box; the Invoices tab still lists them.
