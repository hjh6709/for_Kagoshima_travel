# PWA update safety — invariants and ownership

Integration as installed: vite-plugin-pwa 1.3.0 `registerSW` (registerType `prompt`), workbox-window 7.4.1, generated `sw.js`
(`message {type: "SKIP_WAITING"}` → `self.skipWaiting()`, `clientsClaim()`). The plugin's `updateServiceWorker()` posts
SKIP_WAITING to whatever worker is waiting at that moment, and its `onNeedReload` fires on any update `controlling`
event without telling the app which worker took control or whether another tab caused it.

## Invariants

1. No automatic or update-triggered reload may discard protected user work.
2. A local update attempt completes only from evidence associated with its own target worker.
3. A clean form must not remain blocked by an obsolete dirty-state snapshot.
4. A deferred reload must remain safely recoverable.

## Ownership

| Concern | Single owner | Notes |
|---|---|---|
| "Is reloading safe now?" | `isUpdateSafeNow()` in `main.tsx` | unsaved work registry empty, no active dialog, no pending mutation. Evaluated at request time and again immediately before any reload. |
| Unsaved work of a model-managed form | the form state hook (`useTrackedFormModel`) | baseline = last save, reset, cancel or server fill; registered while dirty and mounted (layout effect, so no gap between a draft closing and the parent model becoming dirty). |
| Unsaved work of a form without a model (sign-in, sign-up, password reset, account settings) | HTML value tracker, **opt-in** via `data-unsaved-fallback` on the `<form>` | model-managed forms are never snapshotted by the tracker, so a saved model cannot stay "dirty" through a stale HTML snapshot. |
| Intermediate input inside a dialog (date sheet before confirm) | active-dialog registry (`hasActiveDialog`) | an open, visible modal is an editing boundary; independent of focus events. Hidden retained dialogs are not active, so they never block. Registered in a layout effect, so the boundary exists in the same commit that opens the dialog. |
| Non-modal local drafts | the component (`useUnsavedWork`) | place search query. |
| Update lifecycle and reload | `pwaStatus.ts` | one attempt, one timeout, one controller classifier, one reload function. The plugin is used for registration and "waiting" detection; its reload is suppressed by routing `onNeedReload` into the same classifier. |

## Update lifecycle

| From | Event | Condition | To | Effect |
|---|---|---|---|---|
| idle | waiting worker detected (`onNeedRefresh`) | | available | auto request (silent if unsafe) |
| available | request (manual or auto) | unsafe | available | manual: "blocked" note; auto: nothing |
| available | request | safe, no attempt | applying | resolve `registration.waiting` → **target**; then post SKIP_WAITING to target |
| applying | any request | attempt exists | applying | same attempt returned, nothing sent |
| applying | no waiting worker at lookup | | available + failed | retryable |
| applying | target `redundant` (replaced before or after dispatch) | | available + failed | a newer waiting worker re-announces via `onNeedRefresh` |
| applying | post throws | | available + failed | |
| applying | timeout (lookup + dispatch + activation) | | available + failed | later events of this attempt are ignored |
| applying | controller becomes **target** | safe now | reloading | exactly one `location.reload()` |
| applying | controller becomes target | unsafe now (work started during the attempt) | reload-pending + blocked | no reload |
| applying | controller becomes a non-null worker that is not the attempt's target | previous controller non-null | reload-pending | not a local completion, no automatic reload; the attempt later fails (target redundant or timeout) without leaving reload-pending |
| idle / available / reload-pending | controller becomes a new non-null worker (another tab activated, or a timed-out attempt's target activated late) | safe now | reloading | exactly one reload; same as the library default for external activation |
| idle / available / reload-pending | same | unsafe now | reload-pending + blocked | persistent "새로고침" |
| any | controller becomes null, or first claim of an uncontrolled document | | unchanged | not an update |
| reload-pending | "새로고침" | unsafe | reload-pending + blocked | |
| reload-pending | "새로고침" | safe | reloading | exactly one reload |
| available | dismiss | | available (hidden) | re-announced by the next `onNeedRefresh` |
| reload-pending | dismiss | — | — | not offered: the notice has no close button, so the safe reload path stays discoverable |

## Dirty-state transitions (model-managed forms)

| Situation | Dirty |
|---|---|
| server fill / initial values / reset | clean (new baseline) |
| value changed (incl. custom date, chips, toggles, search selection) | dirty |
| value reverted to baseline | clean |
| save succeeded (fields cleared or kept) | clean (`markClean` in the same batch as the success state) |
| save failed | dirty |
| explicit cancel | clean |
| hidden screen, still mounted | still counted |
| route change / unmount | dropped (the app already discards that input) |
| date sheet open (draft before confirm) | blocked by the active dialog; on confirm the parent model becomes dirty in the same commit; on cancel nothing remains |

Pending API mutations are checked by the same safety function at request time and before reload.
