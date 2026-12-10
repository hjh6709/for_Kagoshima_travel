# UI patterns and interaction vocabulary

Choose patterns for a real user task. Existing visual tokens and layout are in [DESIGN](../../DESIGN.md). A visual resemblance alone does not establish behavior or accessibility.

| Pattern | Meaning and appropriate use |
| --- | --- |
| App bar / toolbar / tab bar | Page context/navigation / contextual commands / primary destinations. Existing travel tabs are trip-local; avoid competing global navigation. Use links with aria-current for navigation and tab/tabpanel semantics for actual tabs. |
| Segmented control / chip / badge | Mutually exclusive modes / selectable filter / status or count. A badge need not be interactive. |
| Hero / editorial / card grid / bento / split view | Emphasis / narrative / comparable items / varied tile layout / simultaneous panes. Not interchangeable. Desktop itinerary-map split is a proposal, not current layout. |
| Timeline / list / table / carousel / horizontal scroll | Ordered route / scannable retrieval / comparison / discrete slides / continuous overflow. Keep chronology and selection consistent. |
| Toast / snackbar / banner / inline error | Transient information / optional real recovery action / persistent contextual status / field-local error. Serious failures must remain discoverable; no pretend undo. A notice must not cover or intercept the bottom tab bar, an open sheet's or dialog's actions, or the focused control (WCAG 2.2 2.4.11); it stays inside the app frame and above the safe area. Non-urgent success notices without an action wait while a modal or another notice is visible and are then shown in full, not dropped. Updates, warnings and errors keep immediate display, duration and actions; while a modal is open they are placed away from its actions. |
| Modal / alert dialog / confirm / bottom sheet | Modality blocks background interaction; alert dialog requests a response; confirmation is a purpose; sheet is placement and can be modal or nonmodal. Reuse existing components and verify actual semantics. |
| Tooltip / popover | Supplementary description / contextual content or controls. Essential information must not rely on hover. |
| Skeleton / spinner / empty state | Expected layout during loading / activity indicator / absent content and appropriate next action. Never invent progress or data. |
| Label / placeholder / helper / inline error | Persistent input name / example / guidance / validation. Preserve values after recoverable errors. |
| Checkbox / radio / switch / select / combobox | Boolean or multi-select / exclusive choice / two-state setting / finite choices / editable suggestions. No extra required profile fields without need. |
| Calendar / range / time slot / steps / progress | Date selection / travel period / real selectable time / ordered task stages / measurable completion. Do not invent availability. |
| Share / export; bookmark / like; filter / sort | Restricted link vs file; saved vs preferred; inclusion vs ordering. |
| Close / back; refresh / undo; search / zoom; edit / compose | Dismiss vs navigation; reload vs reverse; query vs scale; change vs create. Icon-only controls have accessible names. |
| Sticky / fixed / FAB / CTA | Scroll-context position / viewport position / floating shortcut / main action intent. Do not confuse positioning with importance. |
| Coach mark / onboarding / permission | Contextual guidance / task learning / consent. Location only when needed, with denied-state fallback. |

For each relevant control define default, hover, pressed, focus-visible, disabled, loading, selected, success and error. Specify trigger, transition, dismiss/back, cancellation, retry, focus transfer/return, scroll and input persistence. Use real server success before reporting save, prevent duplicate submissions, honor reduced motion, keyboard, safe areas and virtual keyboard. Keep failures discoverable without color alone.

References: [WAI-ARIA APG](https://www.w3.org/WAI/ARIA/apg/patterns/), [modal dialog](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/), [alert dialog](https://www.w3.org/WAI/ARIA/apg/patterns/alertdialog/), [tabs](https://www.w3.org/WAI/ARIA/apg/patterns/tabs/), [Apple HIG](https://developer.apple.com/design/human-interface-guidelines/). Native visual examples are not proof of web compliance.
