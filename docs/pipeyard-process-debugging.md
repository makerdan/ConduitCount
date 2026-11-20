# Pipeyard process debugging

Process traces are off by default. They are for disposable development data, not for diagnosing production or collecting telemetry.

1. In the **development** environment, set `PIPEYARD_PROCESS_DEBUG=1` and restart **API Server**. The API also requires `NODE_ENV=development` and refuses to enable tracing when `REPLIT_DEPLOYMENT=1` or `REPLIT_ENVIRONMENT=production`. Do not change those production markers to enable logging.
2. Open the development preview in its own tab. In that tab's developer console, run `sessionStorage.setItem('pipeyard.processDebug', '1')` and reload. Enable Debug/Verbose console messages and filter for `pipeyard-process`. This setting stays in the current tab; it does not persist a log history.
3. Use **API Server** workflow logs for the matching `pipeyard-process` records. Match an exact `requestId` from a browser `response` or `accepted` event. The browser's `attemptId` groups events within that browser action and is never sent to the server. A retried or parallel fetch has its own request ID. A blocked, cancelled or failed attempt that never received an API response may have no ID.
4. Disable browser traces with `sessionStorage.removeItem('pipeyard.processDebug')` and reload (or close the tab). Remove `PIPEYARD_PROCESS_DEBUG` and restart the API to disable the server trace. A Vite production build does not read the browser switch.

The `pipeyard-process` entries contain only fixed operation, stage and reason codes, elapsed milliseconds, HTTP status and random correlation IDs. The ordinary HTTP summary logs are separate and unaffected; do not include them in a trace excerpt if they contain record paths. Protect developer tools output generally: the browser's Network panel is **not** a sanitized trace.

## Example: Catalog Save changes

Example using synthetic data; IDs shortened here just for readability:

| Where | Event | What it means |
| --- | --- | --- |
| Browser | `catalog-save control: available` | Save can be activated. For example, `storage` means wait for an in-flight photo upload. |
| Browser | `catalog-save start → validated → request`, attempt A | The handler ran; the draft passed its local checks. Click and keyboard activation of the button follow the same handler. |
| API | `request → authorized → validated → persistence-start → persistence-finished → response: 200`, request B | The API checked record scope and inputs, completed the write and returned a response. |
| Browser | `catalog-save response: 200`, attempt A, request B | The browser received the response. |
| Browser | `catalog-save accepted → ui-updated → refresh-start → refresh-failed`, attempt A | The write was accepted and the editor showed the confirmed row, but a background query failed to refresh. `ui-updated` does not attest to freshness. |

For a rejection, expect `response`/`failed` with `validation`, `permission`, `not-found` or `conflict` where the boundary knows. A network failure, aborted response, undecodable success body or `unknown-outcome` is **not** proof the write failed or succeeded. For example, a committed write can be followed by a response failure. Refresh with `no-refetch` means no active fetch was observed; it is not proof of a fresh server read. `persistence-start` can include checking conditions and locks within the write transaction; only `persistence-finished` signals that the traced persistence call succeeded at its owning boundary.

## Coverage checklist

This list identifies the control or implicit write, its browser operation and the owning boundary. `request` and `response` come from the first-party transport for all matched routes. The API records scope checks and persistence checkpoints where available; `response` records the result even where a route does not expose a separate checkpoint.

| Entry point | Browser trace | Owner / observable outcome |
| --- | --- | --- |
| Add to catalog / Save changes | `catalog-save`: control, start, validation, request, response, accepted, refresh, UI update | Catalog create/update endpoints; API scope, validation and persistence checkpoints |
| Admin Save item | `admin-catalog-save`: control, validation, accepted or failed, refresh, UI update | Same catalog write endpoints; response ID joins the transport and callback |
| Save Yard name (personal/shared) | `yard-name`: control, submit, validation, accepted, cache update | Personal name or workspace rename; no inventory refresh on this path |
| Save preference | `preferences`: control, start, accepted, cache update | Account settings endpoint |
| Create user/admin count session; save admin session title/status | `session-save`: action, API write, refresh | Session create or patch; user navigation and admin editor closure |
| Save areas, finish/reopen session; implicit area progress | `session-save`: start, block/cancel, accepted, refresh | Session patch; a read-only area selection is local, not persisted |
| Save count/user and admin line edits | `count-save` / `admin-count-save`: validation, accepted or failed, refresh | Legacy or location line endpoint; user cache patch and draft reconciliation |
| In-memory count drafts, help completion and Yard selection | `count-draft` / `orientation` / `yard-selection`: draft transition or local storage write | In-memory count state or local/tab storage only; not a server write |
| Create set / Save edits / Apply reviewed totals | `photo-set-create` / `photo-set-save` / `photo-apply`: control, block, acceptance, refresh, local update | Photo-set transactions; applying totals changes count records, whereas uploading alone does not |
| Save site map / Save satellite view | `map-site-save` / `map-satellite-save`: control, validation or native invalid event, request(s), acceptance, refresh | Site-map grant, stage transfer, then configuration; satellite coordinates are never logged |
| Save material-pin placement, move or remove; open/retry map | `map-pin` / `map-view`: placement attempt, response, refresh; view preparation, retry and failure | Session map pin transaction, protected image or Google view. Local geolocation centers the map without saving |
| Add shelf / Save name / retire shelf | `shelf-save`: native form submit, validation, acceptance and refresh for names; transport response for retirement | Shelf create/update. Existing native keyboard submit remains enabled |
| Import file or supplied catalog / add supplied items during count | `catalog-import`: prepare, block, write/refresh, including aggregate partial outcomes; `catalog-api` tracks each actual request | File parsing is browser-only. The count chooser still uses its existing separate create requests |
| Catalog/count/set photo files | `photo-transfer`: file check, grant acceptance, transfer, draft update, failure or retry | App grant and external signed transfer are distinct; a transfer result does not save its reference |
| Typed, wedge and camera scans | `barcode-scan` / `barcode-camera`: validation, match, shelf selection, refresh, permission/failure | Local camera reads are not logged frame by frame; shelf selection can persist progress, not quantities |
| Single/sheet labels, label print, PDF/XLSX/ODS | `label-output` / `pdf-export` / `spreadsheet-export`: action, prepared/download initiated or failed | Local output; no claim that a file was written to disk, a print finished, or the user kept the download |
| Workspace create/copy/invite/member changes and deletions | Allowlisted transport request and response | Existing workflows and dialogs; no diagnostic changes to authorization or saved data |
