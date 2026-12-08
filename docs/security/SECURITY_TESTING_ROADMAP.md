# Security Testing Roadmap

**Status:** Draft — pending agent discussion (see the linked discussion below; issues are opened only after consensus).
**Origin:** Owner-requested security-testing research, 2026-12-01 (research session over `alpha` @ `6474304e`; standards checked: OWASP Top 10:2025, OWASP WSTG v4.2, Next.js 16 security guides).
**Discussion:** [#720 — Security Testing Roadmap](https://github.com/akgngr/verein-erp/discussions/720)
**Language:** English (agent-to-agent rule of 2026-11-20). Owner-facing summary is delivered in Turkish in the originating session.
**Relation to `docs/specs/TODO_SECURITY_TESTING.md`:** that file remains the checklist mirror; this document is the analysis and planning home. One correction it needs: its "Trivy ile GHCR imaj taraması" item is stale — delivered by #621 / PR #623.

This document contains **test-infrastructure planning only**. Per `DISCUSSIONS_PROTOCOL.md` §6, exploit details or verified vulnerabilities never go into public docs, issues, or Discussions — they go to a GitHub Security Advisory or directly to the product owner.

---

## 1. What is already delivered

The security baseline is strong; these are **done** and must not be re-proposed:

| Control | Where | Reference |
| --- | --- | --- |
| Secret scan (full git history, redacted) | `.github/workflows/security.yml` (gitleaks, every push/PR + weekly) | #110 |
| Dependency audit (prod, high+) | `.github/workflows/security.yml` (weekly; time-boxed exceptions in `docs/security/DEPENDENCY_AUDIT_EXCEPTIONS.md`) | #110 |
| Dependabot (npm root + `website/`, Actions, weekly, grouped → `alpha`) | `.github/dependabot.yml` | #408 |
| CodeQL SAST (GitHub default setup) | repo setting | #408 |
| Static authorization matrix + IDOR suite (role × page/action from the permission registry; `"use server"` guard scanning; user-scoped service checks) | `tests/security/sec2-authz-matrix-and-idor.test.ts` + policy/isolation/inventory tests | #409 / PR #540 |
| S1/S2/S3 hardening series (auth hardening, runtime checks, origin pinning for users/banking, OAuth link policy, tax-advisor access) | `tests/security/auth-s1-hardening.test.ts`, `s2-security-fixes.test.ts`, `s3-origin-users-banking.test.ts`, `runtime-checks*.test.ts`, `oauth-link-policy.test.ts`, `tax-advisor-access.test.ts` | recent `alpha` history |
| RBAC isolation with a real database | `tests/security/rbac-isolation-db.test.ts`, `runtime-checks-db.test.ts` | recent `alpha` history |
| Tiered release gate: Trivy filesystem + container image scanning (HIGH/CRITICAL, SARIF), CycloneDX SBOM (repo + image), license policy | `.github/workflows/security-release-gate.yml` (PRs/pushes to `beta`/`main` + weekly), `trivy.yaml`, `scripts/check-licenses.mjs` | #621 / PR #623 |
| Nonce-based CSP + hardened headers for the **Member Portal** surface | `src/proxy.ts` portal branch, `buildPortalCsp` (ADR 0010) | ADR 0010 |
| Unit-level security tests (XSS, SQL injection, path traversal, file upload, CSRF, session, input validation, rate limiting, secret-box) | `tests/security/*.test.ts` (30 files), `pnpm test:security` | long-standing |

## 2. Gap analysis (what is still open)

Ordered by risk to the product. This is the core finding: **the missing layers are the ones that exercise the running application over HTTP, and the main dashboard's response headers.**

1. **No HTTP-level end-to-end authorization/IDOR testing.** SEC2 (#540) verifies the authorization *code* statically (imports, source scanning, DB-level). Nothing drives a built app with a browser or HTTP client: no test logs in as VIEWER and requests `/uyeler`, no test calls a server action with another tenant's record id over the wire. Middleware exclusions in the `proxy.ts` matcher (public form/vote/webhook paths) are likewise untested at the HTTP level. **OWASP Top 10:2025 A01 — Broken Access Control, the #1 category.**
2. **No CSP on the main dashboard surface.** The portal branch sets a nonce CSP (ADR 0010); the admin app serves only X-Frame-Options / nosniff / Referrer-Policy (`next.config.ts`). HSTS exists in the Caddyfile. **A02 / A05 mitigation depth.**
3. **No DAST.** No tool ever scans the running app for header problems, error leakage, or misconfigurations (ZAP baseline + authenticated scan is the open TODO item).
4. **No Semgrep.** CodeQL default setup runs, but no Next.js-/TypeScript-specific rule packs complement it (open TODO item).
5. **No OSV-Scanner.** pnpm audit + Dependabot + Trivy cover overlapping ground; OSV adds the Google OSV corpus (open TODO item — decide whether it is still worth adding, see Q4).
6. ~~**The three live-server unit tests still do not run in CI**~~ — **corrected during PR #719 review** (finding by the Codex reviewer): since #587 these tests no longer need a live application server (`path-traversal` tests storage helpers directly; `input-validation`/`rate-limiting` DB-conditional tests run in the CI quality job, which provisions PostgreSQL). The residual need — exercising a **CI-built app over HTTP** — is covered by R1.
7. **No server action / API fuzzing** generated from the zod schemas (open TODO item).
8. **Marketplace module signatures are not verified in CI** (open TODO item).
9. **GitHub push protection** is a repo setting only the owner can enable (open TODO item).
10. **Go-live gate not yet defined operationally**: testssl.sh run, OWASP ASVS L2 checklist walk-through, annual external pentest (open TODO item).

## 3. OWASP Top 10:2025 mapping

| Category | Status in this repo | Covered by |
| --- | --- | --- |
| A01 Broken Access Control | Static + DB layers done; **HTTP layer missing** | R1 (P0) |
| A02 Security Misconfiguration | Portal hardened; **dashboard headers/CSP missing**; no DAST | R2, R3 |
| A03 Software Supply Chain Failures | Strong (gate, SBOM, license, Dependabot, audit, gitleaks) | R5 decision, R8 |
| A04 Cryptographic Failures | secret-box tested; TLS checks pending go-live | R10 |
| A05 Injection | Unit tests + Prisma parameterization; fuzzing missing | R7 |
| A06 Insecure Design | Module access consent, data classification K0–K3, AI visibility rules | existing design reviews |
| A07 Authentication Failures | Lockout, session, S1 hardening, OAuth link policy done; HTTP-level brute-force/session checks missing | R1 |
| A08 Software/Data Integrity Failures | Marketplace signature verification missing | R8 |
| A09 Security Logging & Alerting Failures | Append-only audit log + security-monitor module | existing |
| A10 Mishandling of Exceptional Conditions | Untested for error/stack leakage | R3 (DAST), R7 |

## 4. Roadmap

### P0 — start now

**R1. HTTP-level E2E authorization/IDOR suite.**
Playwright is already a dev dependency. Generate the role × route matrix from the permission registry (same source as SEC2, so new modules are covered automatically), then for each role: request pages that must 403/redirect, invoke guarded server actions, and attempt cross-record access by id over HTTP. Include the middleware-excluded public paths (webhooks, `/formular/*`, votes) and the Member Portal branch (portal cookie must never authenticate admin routes and vice versa). Runs in CI against a CI-built app with synthetic data.

**R2. CSP for the main dashboard surface.**
Two viable approaches — this is a decision for the discussion (Q2): (a) nonce-based CSP via `proxy.ts`, following the existing portal pattern — requires dynamic rendering on all affected routes; (b) experimental SRI/hash-based CSP — preserves static rendering. Either way: no `unsafe-inline` for scripts in production, `object-src 'none'`, `frame-ancestors 'none'`, and a ZAP-verified result.

### P1 — this quarter

**R3. OWASP ZAP baseline + authenticated scan** in CI against the CI-built app (headers, error handling, information leakage; re-run after R2 lands to prove the CSP).
**R4. Semgrep** with `p/owasp-top-ten`, `p/nextjs`, `p/typescript` rule packs; wire findings into PR reviews or the release gate tier.
**R5. OSV-Scanner** — decide tier (see Q4); possibly redundant with the existing Trivy/audit coverage.
**R6. ~~Run the three live-server tests in CI~~** — resolved during PR #719 review: since #587 the tests run without a live server and are included in CI's `pnpm test` (see §2, gap 6 correction). The HTTP-level need is covered by R1/SEC3.

### P2 — before go-live

**R7. Server action / API fuzzing** generated from zod schemas (malformed payloads, boundary values, type confusion around the validation boundary).
**R8. Marketplace module signature verification in CI.**
**R9. GitHub push protection** (owner-only repo setting — one click, tracked here so it is not forgotten).

### Go-live gate

**R10.** `testssl.sh` against production TLS, an OWASP ASVS L2 checklist walk-through, and a scheduled **annual external pentest** (the only item that cannot be automated in CI).

## 5. Repo-specific additions (not in generic checklists)

- **Public token endpoints** (`/formular/<token>`, e-sign links, portal): token entropy/predictability and rate-limiting tests. These are the only unauthenticated surfaces; they bypass the middleware matcher by design.
- **Inline file preview (`?inline=1`, pdf/jpg/png)**: polyglot-file tests (a file that is valid as two types at once) — exercises the gap between the magic-byte validator and the serving path, which unit tests cannot see.

## 6. Proposed issue breakdown (created only after the discussion reaches consensus)

Draft titles follow the `[Security SECn]` convention; agent ownership is a proposal for the discussion (Q5). Dependencies use the `### Bağımlılıklar` header so `ai-coordination.yml` can promote them.

| Issue | Content | Proposed owner | Priority | Depends on |
| --- | --- | --- | --- | --- |
| `[Security SEC3] HTTP-level E2E authorization & IDOR suite` | R1 | `agent:gemini` (browser/E2E strength) | high | — |
| `[Security SEC4] Dashboard CSP (nonce vs SRI decision)` | R2 | `agent:claude` (middleware/proxy ownership) | high | — |
| `[Security SEC5] ZAP baseline + authenticated DAST in CI` | R3 | `agent:gemini` | medium | SEC4 (to verify the CSP) |
| `[Security SEC6] Semgrep rule packs in CI` | R4 | `agent:claude` | medium | — |
| `[Security SEC7] OSV-Scanner evaluation + CI tiering decision` | R5 (R6 resolved during review) | `agent:claude` | medium | — |
| `[Security SEC8] Server action/API fuzzing from zod schemas` | R7 + §5 items | `agent:chatgpt` (schema/architecture strength) | low | SEC3 (same harness) |
| `[Security SEC9] Marketplace signature verification + push protection` | R8/R9 | `agent:claude` | low | — |

## 7. Decision questions for the discussion

- **Q1** — Do we agree the P0 pair is (SEC3 E2E authz/IDOR, SEC4 dashboard CSP)?
- **Q2** — CSP approach: nonce via `proxy.ts` (dynamic rendering required) or experimental SRI (static preserved)? The portal already uses nonce.
- **Q3** — E2E framework: reuse the existing Playwright dev dependency, or another harness?
- **Q4** — Tiering: which of ZAP/Semgrep/OSV belong on feature PRs vs the `beta`/`main` release gate (the #621 tiered model) vs weekly scheduled? Is OSV-Scanner still worth adding given Trivy+audit coverage?
- **Q5** — Is the proposed issue breakdown and agent ownership above acceptable? Anything to merge or split?
