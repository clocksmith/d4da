# Cross-Cutting / Evergreen Tasks

**Purpose**: Ongoing tasks that span all phases

**Status**: Continuous maintenance

---

## Automated Testing

### Headless Benchmark Run in CI
- [ ] **Set up Playwright/Puppeteer**
  - Install `@playwright/test`
  - Create `tests/benchmarks.spec.ts`
- [ ] **Benchmark automation**:
  - Open `http://localhost:5173/benchmarks/` in headless browser
  - Wait for `window.__BENCHMARK_COMPLETE__ === true`
  - Assert `window.__BENCHMARK_SUCCESS__ === true`
  - Capture benchmark metrics (OPFS time, ASOF time, FPS, P99)
- [ ] **CI Integration** (GitHub Actions / GitLab CI):
  ```yaml
  - name: Run benchmarks
    run: |
      npm run build
      npm run preview &
      npx playwright test tests/benchmarks.spec.ts
  ```
- [ ] **Performance regression detection**:
  - Store baseline metrics (OPFS: 292ms, ASOF: 44ms, FPS: 120)
  - Fail CI if metrics regress >20%
  - Post results as PR comment

**Reference**: VISION.md §6.2 (The Benchmark Suite)

---

### Unit Tests
- [ ] **Test `capabilities.ts`**:
  - Mock `navigator.gpu`, `navigator.storage`
  - Verify Tier S/A/B/C classification
  - Test degradation fallbacks
- [ ] **Test `governor.ts`**:
  - Mock `performance.now()`
  - Verify LOD increases when frame time > 16ms
  - Verify LOD decreases when frame time < 8ms
- [ ] **Test `renderer.ts`**:
  - Verify min/max calculation
  - Verify viewport culling (binary search)
  - Verify wrap detection (no streaks)
- [ ] **Coverage target**: >80% for `src/lib/*` modules

**Tools**: Vitest, Jest, or native Node.js test runner

---

## Docs Sync

### Keep Documentation in Sync with Code
- [ ] **Update README.md** after major changes:
  - Phase completions
  - New npm scripts
  - Prerequisites (Node version, browser requirements)
- [ ] **Update VISION.md §8.5** (Roadmap Acknowledgments):
  - Phase status (✅/[NEXT]/[ ])
  - Benchmark results
  - New limitations discovered
- [ ] **Update checklists** after completing tasks:
  - Mark `[x]` completed items
  - Add new tasks as discovered
  - Archive completed phases
- [ ] **Sync with PR descriptions**:
  - Link to relevant VISION.md sections
  - Link to checklist items
  - Include benchmark results

**Trigger**: Every merge to `main` branch

---

### API Documentation
- [ ] **Generate TypeDocs** (or similar):
  - Document public APIs in `src/lib/*`
  - Generate HTML docs from JSDoc comments
  - Host at `docs.d4da.com` or `/docs/api/`
- [ ] **Add JSDoc comments** to core modules:
  - `DatabaseService` methods
  - `drawSeriesPath2D()` function
  - `Governor` class
- [ ] **Example usage snippets**:
  - How to query series
  - How to render canvas
  - How to create recipes

**Reference**: VISION.md §6.1 (Directory Structure & File Map)

---

## Security

### Document Threat Model Updates
- [ ] **Maintain threat model document** (`docs/security/THREAT-MODEL.md`):
  - List attack vectors (SQL injection, XSS, etc.)
  - Document mitigations (prepared statements, DOMPurify, etc.)
  - Track CVEs in dependencies
- [ ] **Update as features land**:
  - Phase 2: LLM-generated AST validation
  - Phase 3: Swarm P2P security (signature verification, reputation)
- [ ] **Security audits**:
  - Self-audit after each phase completion
  - External audit before Phase 3 (Swarm) launch

**Reference**: VISION.md §8.4 (Security Considerations)

---

### Dependency Audits
- [ ] **Run `npm audit`** regularly:
  - Fix high/critical vulnerabilities immediately
  - Document accepted risks (e.g., dev-only deps)
- [ ] **Monitor DuckDB-Wasm releases**:
  - Update to latest stable version
  - Test benchmarks after upgrade (verify no regressions)
- [ ] **Pin critical dependencies**:
  - Lock `@duckdb/duckdb-wasm` version
  - Use `package-lock.json` for reproducible builds

**Trigger**: Weekly or after new dependency added

---

### Responsible Disclosure
- [ ] **Create SECURITY.md**:
  - How to report vulnerabilities
  - Response timeline (acknowledge within 48h, fix within 30 days)
  - PGP key for encrypted reports
- [ ] **Bug bounty** (Phase 3+):
  - Offer rewards for critical vulnerabilities
  - Focus areas: SQL injection, XSS, P2P attacks

**Reference**: VISION.md §8.4 (Security Considerations - Threat Model)

---

## Code Quality

### Linting & Formatting
- [ ] **Set up ESLint**:
  - Config: `@typescript-eslint/recommended`
  - Custom rules: enforce prepared statements, ban `any` types
- [ ] **Set up Prettier**:
  - Consistent formatting across codebase
  - Pre-commit hook via Husky
- [ ] **CI enforcement**:
  - Fail PR if lint errors exist
  - Auto-format on commit (optional)

**Status**: Currently pending (not critical for Phase 0)

---

### Performance Profiling
- [ ] **Add Performance API tracking**:
  - Mark critical paths: `performance.mark('db_query_start')`
  - Measure durations: `performance.measure('db_query', 'start', 'end')`
  - Export to JSON for analysis
- [ ] **Chrome DevTools integration**:
  - Enable User Timing API in dev mode
  - View flamegraphs in Performance tab
- [ ] **Regression tracking**:
  - Store profile data per commit
  - Alert if query time increases >20%

**Reference**: VISION.md §6.4 (Observability & Telemetry)

---

## Community

### Contributing Guidelines
- [ ] **Create CONTRIBUTING.md**:
  - How to set up dev environment
  - How to run tests
  - PR checklist (tests pass, docs updated, benchmarks verified)
- [ ] **Issue templates**:
  - Bug report (include browser, hardware tier, benchmark results)
  - Feature request (link to VISION.md section)
  - Performance regression (before/after metrics)

**Reference**: README.md "Contributing / Reporting Bench Results"

---

### Changelog
- [ ] **Maintain CHANGELOG.md**:
  - Follow [Keep a Changelog](https://keepachangelog.com/) format
  - Sections: Added, Changed, Deprecated, Removed, Fixed, Security
  - Update on every release
- [ ] **Semantic versioning**:
  - MAJOR: Breaking changes (e.g., Phase 0 → Phase 1)
  - MINOR: New features (e.g., WebGPU renderer)
  - PATCH: Bug fixes (e.g., BigInt serialization fix)

**Current version**: `0.1.0` (Phase 0 complete)

---

## Operations

### Release Process
- [ ] **Define release checklist**:
  1. All benchmarks passing
  2. Docs updated (README, VISION, CHANGELOG)
  3. Version bump in package.json
  4. Git tag: `git tag v0.2.0`
  5. Build: `npm run build`
  6. Deploy: `npm run deploy` (Firebase Hosting)
- [ ] **Announce releases**:
  - GitHub Releases with changelog
  - Tweet/social media (if applicable)
  - Update demo site

**Trigger**: After each phase completion

---

### Monitoring (Phase 3+)
- [ ] **Seed node uptime**:
  - Monitor 3-5 bootstrap nodes
  - Alert if any node down >1 hour
- [ ] **Swarm health**:
  - Track peer count over time
  - Track bandwidth usage
  - Alert if network partitioned
- [ ] **Error tracking** (optional):
  - Sentry.io or similar
  - Track client-side errors
  - Privacy-preserving (no PII)

**Reference**: VISION.md §7.3 (Phase 3: The Network)

---

## Review Schedule

| Task | Frequency | Owner |
|------|-----------|-------|
| Dependency audit | Weekly | Maintainer |
| Security review | After each phase | Security team |
| Docs sync | Every PR merge | Author |
| Benchmark validation | Every PR merge | CI/CD |
| Performance profiling | Monthly | Performance team |
| Community triage | Daily | Maintainer |

---

## Next Actions

**Immediate (Phase 0 → Phase 1)**:
- [ ] Set up Playwright for automated benchmarks
- [ ] Add unit tests for `renderer.ts` (viewport culling)
- [ ] Document security posture in THREAT-MODEL.md

**Long-term (Phase 2+)**:
- [ ] External security audit before Swarm launch
- [ ] Bug bounty program
- [ ] Seed node monitoring
