# Commercial UI quality and evidence — v0.1

A build, correctly named component, attractive mockup or pixel match does not establish commercial UI quality. This is a review contract with a proposed numerical target; no existing score or production certification.

| Dimension | Weight | Required evidence |
| --- | ---: | --- |
| Visual hierarchy and craft | 20 | Actual screens; type, alignment, space, color, icons and content hierarchy |
| Core task usability | 20 | Observed task success, error/recovery, effort and feedback |
| IA and navigation | 15 | Actual routes, back/refresh, scope, context preservation |
| Interaction and state completeness | 15 | Relevant normal, selected, disabled, loading, empty, error, offline, denied states |
| Responsive/platform | 10 | Existing narrow/mobile checks plus applicable wide/tablet, safe areas, keyboard and representative devices |
| Accessibility | 10 | Applicable WCAG 2.2 AA, actual contrast, focus, keyboard, screen reader and reflow; internal 44 CSS px touch target |
| Perceived performance/trust | 10 | Measured response, truthful feedback, privacy, data integrity and recovery |

Rate 0–5: 0 confirmed broken/absent; 1 rough; 2 functional but inconsistent; 3 coherent tested normal paths; 4 commercial-ready in tested relevant states; 5 exceptional comparative/user-validated craft. UNKNOWN and NOT_TESTED are not zero or pass. Do not aggregate missing dimensions or generalize one screen. Proposed target: 90/100, all dimensions >=4/5, no hard stop, independent review and real user/device evidence; calibrate with owner. Not an industry standard.

Hard stops: data loss/duplicate creation, private-data leak, blocked core task or recovery, misleading selection/directions/verification, critical accessibility failure. Existing security and operational release gates remain separate.

## Evidence workflow
1. Establish exact base/head, screen/state, device/viewport, synthetic fixture and limitations. Use comparable data, clock, fonts and locale.
2. Capture actual before/after screens for affected tasks and relevant failure states. Record interactions, keyboard/touch, responsive and accessibility outcomes; not AI mockups. Reuse unchanged applicable evidence.
3. Independent reviewer checks actual appearance and behavior, records the reviewer, reviewed HEAD SHA, issues, supporting evidence and disposition in the PR. Repeat the review if the reviewed evidence changes. Report NOT_REVIEWED, CHANGES_REQUIRED or READY_FOR_OWNER_REVIEW. Owner decides release; self-review and green CI are not approval.
4. After approval, stable screens may become visual regression baselines using Playwright toHaveScreenshot. Never approve the first golden automatically or update to silence a diff. Freeze environment and document any mask. Pixel diff tests consistency, not aesthetic quality.
5. Only synthetic/redacted data, no real private travel, contacts, credentials, token or private library uploads in evidence. Keep captures as limited-retention artifacts rather than binary Git history.

## Initial executable screenshot collection
From apps/web:
- npm ci
- npx playwright install chromium
- npm run test:e2e -- --config=playwright.evidence.config.ts

The separate config builds the real app into its own output directory and starts local Vite preview, on a dedicated loopback port, with the API URL pointing to a different loopback origin and empty map credentials. The initial flow captures start → sample Today → Schedule → empty Flight at Chromium 375x812 and 1280x900, fixed date and locale. It asserts headings/selection, empty state, existing overflow contract and no unexpected external page-request origins. The capture browser blocks service workers so the request guard can enforce the preview origin. PWA registration, offline behavior and live maps require their own checks. Service-worker notices appear on first visit, so a change to notices, the bottom tab bar, sheets or any screen's content layout needs the separate real-build check with the service worker enabled (`apps/web/e2e/pwa-notice.spec.ts`, Playwright projects `pwa-notice-*`; it serves the built app from its own loopback server with synthetic API responses and fails on any violated expectation). It must cover, with real pointer and touch input rather than only bounding rectangles: every bottom tab and a content action pinned to the bottom edge of the scroll area while the notice is visible; keyboard focus of that content action not covered and the notice dismissible by keyboard; content height restored when the notice ends; open-sheet close/confirm and place-detail actions, with the notice absent while the sheet is open and shown afterwards; offline-to-online and repeated connectivity changes while a sheet is open; a waiting service-worker update with unsaved input (no actionable control outside the modal, action still present after it closes, input intact); the hero subtitle contrast and unchanged light-surface text colour; reduced motion. Run it at 195 (200% zoom proxy), 320, 375, landscape 667x375 and desktop 1280. A probe that only records observations is not a gate. No production access or user account required.

Captures and metadata are in ignored ui-evidence-results, outside the ordinary E2E output directory. PR-only/manual ui-evidence workflow uploads artifacts even if a test fails (if available). Screenshots are unreviewed evidence, not goldens. Notices are left visible and their visibility is checked on both sides of the screenshot. After a successful run, CI checks all eight PNG/JSON pairs against the checkout and candidate SHAs from GitHub, verifies capture-time SHA-256 digests and decodes each PNG in Chromium. Digests detect accidental mismatches or isolated file changes. They do not authenticate evidence against someone who can rewrite the files and digests together. Chromium viewport emulation is not a physical phone/Safari test.

Initial scope is intentionally small; the ordinary E2E projects are unchanged. Later approved work can add auth/first-place/edit, map selection, share, offline, permissions and real devices using existing evidence before creating new tests.

References: [WCAG 2.2](https://www.w3.org/TR/WCAG22/), [reflow](https://www.w3.org/WAI/WCAG22/Understanding/reflow), [target size](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum), [focus not obscured](https://www.w3.org/WAI/WCAG22/Understanding/focus-not-obscured-minimum).
