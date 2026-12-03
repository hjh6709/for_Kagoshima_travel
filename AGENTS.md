# Map Planner — shared engineering instructions

Codex, Claude Code and other contributors use this file as the common entry point. Aim for commercial-quality travel software, not merely a functional prototype. Read relevant documents before changing code.

## Start work
- Confirm user scope, current branch/worktree and dirty state, latest main, existing relevant PRs and completed evidence. A ChatGPT session rollover does not imply developer work stopped.
- Preserve user changes. One working branch/worktree; independent main-based PR, no stacked PR, duplicate PR or unnecessary draft. Reuse an existing in-scope PR. Do not silently rebase, delete, or restart another contributor's work.
- Distinguish observed facts, reported results, proposals and approved scope. Unknown is not pass or failure. Never describe unimplemented functionality as delivered.

## Source of truth
- [PRODUCT](PRODUCT.md) and [document index](docs/README.md): current purpose, PRD, FEATURES, USER_FLOW, TECH_DESIGN and runbooks.
- [DESIGN](DESIGN.md), .impeccable/design.json and apps/web/src/styles/tokens.css: Pocket Atlas visual identity and existing tokens. Preserve until a specific change is justified and approved.
- User-facing design work must use [UI patterns](docs/design/UI_PATTERNS.md), [reference decisions](docs/design/DESIGN_REFERENCES.md), [screen contracts](docs/design/SCREEN_CONTRACTS.md) and [quality/evidence contract](docs/design/QUALITY_GATE.md).
- Code, current tests and OpenAPI establish current behavior. When documents disagree, report and reproduce the discrepancy; update the relevant contract in the same PR. Proposed future surfaces are not approved features.

## Design and implementation
- Start with the user task, exact screen/state, current baseline and failure paths. Specify reference, intended behavior, alternatives, trade-off and acceptance criteria. Do not equate a generic card layout or fashionable styling with high-quality design.
- Use existing components and semantic tokens. Define hierarchy, type, spacing, icons, meaningful states, focus, responsive behavior, motion and recovery. Respect the different densities of planning, travel-day use and future discovery. Avoid duplicate navigation and controls for unavailable features.
- Apply web semantics and applicable WCAG 2.2 AA criteria; 44 CSS px primary touch targets are a project target. Actual device, keyboard, reflow and screen-reader evidence is needed; a screenshot alone is insufficient.
- Keep public content, private trips and restricted shares separate. Do not publish private attachments, credentials, actual travel data, share tokens or personal identifiers in commits, logs or screenshots. Use synthetic fixtures and avoid paid provider calls in tests.
- Do not change API, schema, authentication, dependencies or production settings merely for visual cleanup. Check rights, costs, security and compatibility where affected.

## Validate and hand off
- Reuse relevant unchanged evidence, explain what needs rerunning. Web: npm run typecheck, npm run test:unit, npm run build and relevant npm run test:e2e in apps/web. API: applicable go test, race/vet and real PostgreSQL tests. Use existing runbooks.
- User-facing changes require actual before/after evidence, state and task verification, accessibility/responsive review and independent visual review per QUALITY_GATE. Capturing an image or green CI does not approve a design. No automatic golden updates to silence a diff.
- Report exact base/head, changed files, commands actually run, results, omissions, blockers, remaining issues and one next action. Self-review is not independent acceptance.
- No merge, production deploy, migration, production access or branch-protection change without required owner authorization. Account for automatic CD before merge.

These rules are repository-scoped. ChatGPT session archives and private research libraries are not required dependencies for normal development.
