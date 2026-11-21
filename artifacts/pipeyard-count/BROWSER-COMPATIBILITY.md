# Browser compatibility and smoke checks

Pipeyard Count targets modern browsers with ECMAScript 2022 support:

| Browser | Minimum supported version |
| --- | --- |
| Chrome | 94 |
| Edge | 94 |
| Firefox | 93 |
| Safari (macOS and iOS) | 15.4 |

The Vite production build targets ES2022 for JavaScript and CSS. The layout
includes `vh` fallbacks for dynamic viewport units, and the sticky header stays
opaque when backdrop filtering is unavailable. Mobile pages do not disable
pinch-to-zoom.

## Repeatable smoke check

Run `pnpm --filter @workspace/pipeyard-count run build`, then use a non-production
yard account to complete these steps in each supported desktop browser. Use
390 × 844 for the mobile checks in Safari on iOS and Chrome on Android.

1. Open the app, follow **Sign in**, authenticate, and confirm the saved sessions
   page loads. Navigate to **Item catalog** and back.
2. Add or edit an item, upload a JPG/PNG/WEBP photo, save, reload, and confirm
   the details and image remain. Remove the photo and save again.
3. Start a session, count an item with a 20 ft unit length using 2 singles,
   three 5-piece bundles, 4 overstock singles, and two 10-piece lifts. Confirm
   the exact totals are 41 pieces and 820 linear feet. Save the count, reload,
   and confirm both values remain unchanged.
4. Open **Export** and download **Export .xlsx** and **Export .ods**. Confirm both
   files open and contain the item row and exact piece/feet totals. For a PDF,
   choose **Save PDF report**, leave **Include saved photo evidence** unchecked
   for a count-only report, then choose **Download PDF**. Confirm the report
   contains the saved count table and totals.
5. At mobile width, open and close navigation, edit a catalog item, enter and
   save a count, and open the export menu. Confirm controls remain reachable
   without horizontal page overflow and pinch-to-zoom remains available.

Download prompts and the app used to open downloaded files depend on the browser
and operating system. **Save PDF report** creates a downloadable report in the
app; it does not use the browser's print dialog.
Internet Explorer, obsolete browser releases, and embedded webviews are not
supported.

## Shared Yard pilot rehearsal (development only)

This is one bounded rehearsal of a shared count, not a browser certification,
security review, load test, or production-readiness check. Do not use production,
customer information, real invitations, or private photo-review links. Do not
start or repair services as part of this checklist.

### Before starting

Proceed only when all of these are true:

- The operator is authorized to use the approved **development** environment.
  Its existing web and API workflows, development database, Clerk sign-in, and
  database connection are already available. Photo storage is needed only for
  the optional photo scenario.
- A designated disposable **shared** Yard is available, with no customer or
  valuable inventory data. Both crew accounts already have authorized access
  to this Yard. Use the approved development account/membership setup; do not
  send invitations during this rehearsal.
- Two distinct, already-authorized crew identities are available:
  - **Crew A — desktop:** creates and owns the rehearsal session, starts the
    controlled conflict, and checks saved results.
  - **Crew B — phone:** opens the same shared session and Yard, creates the
    competing unsaved draft, and confirms it survives the conflict.
- The selected Yard has three disposable catalog items: one **20 ft** item for
  the two-area count, one separate item for the saved-zero check, and one item
  to leave uncounted. The 20 ft item's vendor/SKU can be recorded below as a
  disposable alias; do not copy customer identifiers.
- For the primary rehearsal, a phone and desktop browser are both available.
  Record each browser and version. This one run does not certify the full
  browser matrix above.

If any prerequisite is missing, mark the affected scenario **BLOCKED** before
writing counts. Do not substitute a private Yard, a production account, a
single identity, or a different Yard.

### Primary count scenario

In **Count Sessions**, choose **New count**, give the session a disposable
name, select **Areas first, then primary**, enter **North Rack** and **South
Rack** as the named areas, and choose **Start counting**. In the new session,
select **Area Counting** so either crew member can choose a configured area
directly. Leave **Primary location** at zero. Keep the session open until the
steps below are complete. Enter quantities in the same 20 ft catalog item in
both areas:

| Area / item | Saved quantity | Expected footage |
| --- | ---: | ---: |
| North Rack — 20 ft item | 7 singles | 140 ft |
| South Rack — same 20 ft item | 11 singles | 220 ft |
| North Rack — zero-check item | 0 singles, explicitly saved | 0 ft |
| South Rack — zero-check item | Not saved | Not counted |
| North and South Rack — uncounted item | Not saved | Not counted |
| **Combined session** | **18 pieces** | **360 ft** |

Run these checkpoints in order:

1. **Confirm shared context.** Crew A signs in on desktop and selects the
   disposable shared Yard. Crew B signs in on the phone and selects that same
   Yard. Both open the same new in-progress session. If either account sees a
   different Yard or cannot open the session, stop and mark the step blocked.
2. **Exercise one same-line conflict in North Rack.** Before either person
   enters a count, both open the 20 ft item in North Rack. Crew A enters **2**
   singles and chooses **Save count**. Confirm the saved preview/message is
   **2 pieces / 40 ft**. Without refreshing Crew B's page, Crew B enters **7**
   singles and chooses **Save count**. The app must report that the saved count
   changed, show Crew A's saved **2 singles / 40 ft**, and retain Crew B's
   unsaved input of **7**. Do not choose **Use saved values**. Choose **Keep
   my inputs for the next save**, then save again. Confirm North Rack now has
   **7 pieces / 140 ft**. If the saved value or phone draft is lost or
   overwritten without this review, stop; do not continue writing.
3. **Distinguish saved zero from uncounted.** In North Rack, select the
   zero-check item, enter **0** explicitly, and choose **Save count**. In
   **Session items**, it must say **Counted** and show **0 pcs**. The separate
   untouched item must say **Not yet counted**. Move to South Rack: the
   zero-check item must also be **Not yet counted there**, because no count
   line was saved for that area.
4. **Save the same item in South Rack.** Crew A or B enters **11** singles for
   the same 20 ft item and chooses **Save count**. Confirm **11 pieces /
   220 ft**. Do not add quantities from North Rack again while in South Rack.
5. **Reconcile before closing.** Check North Rack at **7 pieces / 140 ft** and
   South Rack at **11 pieces / 220 ft**. The saved zero contributes **0 / 0**;
   uncounted items contribute no saved count. Combined session totals must be
   exactly **18 pieces / 360 ft**. If any value differs, stop and record the
   failure before completing the count.
6. **Complete and reload.** Choose **Complete count**. Confirm the complete
   status and read-only notice. Reload the session on desktop and phone.
   Confirm the saved values and **18 pieces / 360 ft** remain, count inputs
   are disabled, and the session still says it is complete. Do not choose
   **Reopen count**.
7. **Reconcile all current exports from the completed session.** For each file,
   check the locations, the 20 ft item's two area rows, and the combined
   session total:
   - **PDF:** **Export** → **Save PDF report** → leave **Include saved photo
     evidence** unchecked → **Download PDF**. Check North Rack **7 / 140 ft**,
     South Rack **11 / 220 ft**, and combined **18 / 360 ft**.
   - **XLSX:** **Export** → **Export .xlsx**. Open the downloaded workbook and
     check the same two area rows and combined total.
   - **ODS:** **Export** → **Export .ods**. Open the downloaded workbook and
     check the same two area rows and combined total.

   The saved-zero item may appear as a zero row; its **Counted** versus **Not
   yet counted** distinction is checked in Session items above. Do not treat a
   download prompt, filename, or successful download alone as a reconciliation.

### Optional photo and pin scenario

This scenario is separate from the primary count and is not required for a
direct count or for its pass result. Use a separate in-progress session in the
same disposable Yard so applying a pin cannot change the primary session's
expected totals. Skip or mark this scenario **BLOCKED** if approved development
photo storage or a safe sample image is unavailable.

1. On the phone, open **Capture photos**, choose the test area, provide a
   non-sensitive set name, and select a disposable JPG, PNG, or WEBP sample.
   **Upload complete** or **Uploaded — not yet saved** means only that bytes
   transferred; it is not a durable handoff. Choose **Save for review** and
   wait for **Ready for review** with the saved-photo count.
2. On desktop, refresh the photo review, open the saved set, and confirm the
   correct Yard, session, area, and image are visible. If the set is missing,
   empty, or cannot be reopened, do not count the upload as a handoff.
3. In that separate photo session, choose the **manual** photo layout, choose
   **Place pin**, and add a pin mapped to the 20 ft item with a label and
   quantity **3**. Choose **Save edits**. Reload and reopen the set; confirm
   the pin and mapping remain saved while inventory is still **0 pieces /
   0 ft**. Saving or moving a pin is evidence only; it must not silently
   change inventory.
4. Choose **Confirm current counts for apply**, then explicitly choose **Apply
   reviewed totals**. Confirm the separate session now has **3 pieces / 60 ft**.
   Without both review and Apply, the saved pin must remain separate from the
   inventory count.

Do not require photos, maps, or barcodes to complete the primary direct-count
scenario. Do not include photo evidence in the primary PDF export.

### Result and stop record

Mark each step **PASS**, **FAIL**, or **BLOCKED**. A failed step is not repaired
by repeating it until it passes. Stop further writes on the affected scenario;
preserve the disposable Yard for diagnosis and record the first failing step.
Mark a scenario **PASS** only when every required step in that scenario passes.
The optional photo scenario has its own result and does not change the primary
scenario's result.

Record only sanitized details here or in an approved development-only record.
Use aliases rather than real names, customer data, credentials, session or
photo-review links, signed URLs, or raw request headers/logs. Redact private
domains, query parameters, and identity details from screenshots.

| Step | Result (PASS / FAIL / BLOCKED) | Expected outcome | Actual outcome / first failure | Client and environment | Safe evidence reference |
| --- | --- | --- | --- | --- | --- |
| Prerequisites |  |  |  |  |  |
| Shared context |  |  |  |  |  |
| Same-line conflict |  |  |  |  |  |
| Saved zero / uncounted |  |  |  |  |  |
| Area and session totals |  |  |  |  |  |
| Completion after reload |  |  |  |  |  |
| PDF / XLSX / ODS reconciliation |  |  |  |  |  |
| Optional photo handoff and pin Apply |  |  |  |  |  |

A successful primary rehearsal supports only a **limited development pilot**
with the recorded identities and environment. It is not evidence of production
readiness, broad browser compatibility, security certification, or a completed
rehearsal until someone records actual results above.

Product references: [development architecture](../../ARCHITECTURE.md),
[session and export flow](src/App.tsx), and
[shared-count, export, photo, and pin scenarios](tests/count-entry.test.mjs).

## Validation record

The build and smoke checks should be rerun after browser-sensitive changes. The
Replit development environment used for this task provides Chromium only; it
does not include Firefox, Safari, or Edge, so this change has not been
independently exercised in those engines. Test those entries in their native
browsers before treating the browser matrix as fully verified.
