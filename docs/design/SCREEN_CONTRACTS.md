# Screen contracts and task boundaries

Read [PRODUCT](../../PRODUCT.md), [FEATURES](../FEATURES.md), [USER_FLOW](../USER_FLOW.md) for existing scope and routes; [DESIGN](../../DESIGN.md) for visual identity. This extends the review contract, not the product route or data contract.

| Current surface | User task and hierarchy | Review evidence / failure states |
| --- | --- | --- |
| / | Understand product; start/login or demo | Clear value and distinct actions; no inactive search or false popularity; mobile/wide |
| /demo | Explore sample travel experience | Explicit sample context, Today/Schedule/Map/Flight transitions; no real booking |
| /manage | Authenticate or create/find trip | Labels, validation, recovery, empty and populated lists, state preservation |
| Owner edit hub/sections | First place → first schedule → trip view; edit | Existing #338 flow; actual save, duplicate submit, errors, date and back navigation |
| Today | Identify next action and local information | Date/phase, next schedule, route, preparation; before/during/after, empty/offline |
| Schedule/checklist | Inspect or edit ordered visits/preparation | Segment, date strip, timeline, meaningful selected state; repeated place/date, recovery |
| Map/place detail | Connect selected visit to map and directions | Day/panel/pin consistency; no coordinates, provider failure, denied location, offline, focus/dismiss; reconcile #343 |
| Flight/emergency | Inspect critical information | Empty vs real booking; no fabricated information, local handoff |
| /share/:token | Read permitted travel information | Owner-only fields/actions excluded; invalid/expired/replaced, offline; no real token in evidence |
| Account/delete | Manage account and data | Clear irreversible intent, safe focus/cancel, authentication/error and deletion contract |

Future proposal only: public discovery and guide detail → authenticated template import → editable trip; later qualified SeoulCheck validation and private memories. Distinguish editorial discovery, productive planning, glanceable travel-day use and photo-led memories. Wide desktop split and global navigation are design candidates requiring explicit decisions. Current desktop phone-frame is documented and not automatically removed.

A change must state route/scope, user intent, required content/order, primary and secondary actions, component/token, responsive behavior, interaction transitions, input retention, relevant loading/empty/error/offline/denied states, accessibility, fixture and acceptance task. Use actual capture/review evidence from QUALITY_GATE; a wireframe is not runtime proof.
