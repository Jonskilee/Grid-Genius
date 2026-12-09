# Chaos³ Studios — Quality and release gates

Status: adopted development checklist; implementation and evidence are pending unless explicitly recorded. Applies to human-written, AI-assisted and upstream code alike.

## G0 — Every change (from now)

- Start from a known working commit; use a feature branch for risky changes. Keep diffs focused and review them before merging.
- Record purpose, version, defects and test results; never label a build or test successful without evidence.
- Preserve approved UI, gameplay and accessibility unless a change is explicitly approved.
- Never commit private credentials, signing keys, personal information or unlicensed assets. Review dependency changes and licences.
- Preserve a known-good release and rollback instructions. Treat database migrations and persistent user data as separate rollback risks.
- Keep additional paid services or plan upgrades subject to founder approval.

## G1 — Once the current feature/feasibility milestone is accepted

- Establish a reproducible baseline and automated smoke/regression tests before moving or removing working code.
- Introduce formatting, linting, static analysis and dependency checks in a separate CI workflow; initially report existing findings without blocking all development.
- Pin dependencies and build toolchains where practical; capture dependency inventory/SBOM and build provenance.
- Classify findings by severity; fix critical/high security issues promptly, not just before release.
- Establish measurable baseline performance and memory usage. Do not introduce gratuitous rewrites.

## G2 — Feature-complete beta / technical refinement

- Refactor incrementally: remove verified dead code, consolidate duplication, clarify names and module boundaries, simplify unnecessary complexity and document non-obvious decisions.
- Verify behavior against G1 regression tests after each change. Preserve approved appearance, controls, functionality and stored user data.
- Add targeted unit/integration tests for edge cases, error handling, offline operation where applicable, and recovery after interruptions.
- Run security review, dependency vulnerability scan, licence/asset review, and secret-exposure checks; manually validate significant findings.
- Test supported phone/tablet/display sizes, accessibility (contrast, readable text, touch targets, keyboard/controller navigation where applicable), performance, memory and battery use.
- Record known defects and assess severity. Avoid spending build minutes on cosmetic-only documentation changes.

## G3 — Release candidate, before v1.0 / any external commercial release

- Review all G1/G2 evidence; enforce agreed CI checks as release gates after validating them.
- No known unresolved critical/high security or release-blocking functional defects. Document and explicitly approve any lower-severity exceptions.
- Verify signed release artifact, version, signing continuity, checksum, permissions, dependency/licence notices, source obligations, privacy disclosures, and store requirements.
- Validate clean installation and supported upgrade/data preservation on real devices. Verify recovery/rollback procedure and release notes.
- Obtain founder approval before publishing. Record tested device/OS, commit, artifact, date, results and known limitations. Do not claim a complete audit just because scanners passed.

## G4 — After release

- Maintain a bug and vulnerability reporting route; triage issues, reproduce failures, patch and regression-test.
- Review dependency/security updates regularly and before each release; monitor costs and storage retention.
- Use minimal data collection; do not introduce analytics or telemetry without a clear need and approval.
- Revisit quality gates for new platform, major feature or architecture change.

## Evidence and ownership

Every future development handover should reference this file and name the next applicable gate. Track each gate in repository issues or release checklists; check off items only with evidence. A documented gate is not automatic enforcement or a completed audit. CI configuration changes, test implementation and fixes are separate work, scheduled by milestone. No new paid tooling or automatic release authorized by this policy.

## Grid Genius — project-specific timing and checks

- G0: continue current multiplayer/feature development; preserve approved phone/tablet layouts, audio, branding, profiles and signing identity.
- G1: after the current multiplayer milestone is accepted, baseline Classic and Duel gameplay; introduce ESLint, JS syntax checks (including inline scripts), CodeQL for JavaScript, dependency audit/Dependabot once an explicit locked dependency manifest exists, and Playwright tests. Confirm actual eligibility/cost before enabling paid/private-repository features.
- Test puzzle solvability, drag/drop, rotate/flip, hints, timing, save/recovery, leaderboard correctness, friends/invites, reconnect, timeout, rematch, duplicate requests, version compatibility, PWA cache updates and APK profile persistence.
- G2: review Supabase Security Advisor, RLS policies, grants, RPC/Edge Functions and authentication/identity; test cross-user access, score tampering, replay/race conditions, input validation, abuse rate limits and signing credential access. Use test accounts/staging; no destructive production tests. Review privacy, data retention and account recovery/deletion.
- G3: before v1.0 or earlier commercial distribution, verify APK signing continuity, PWA upgrade, migration/backup/restore rehearsal and user data protection. Physical device acceptance with founder and family testers, plus broader beta if appropriate.
- Keep existing build and production configuration unchanged until a scoped implementation is approved.
