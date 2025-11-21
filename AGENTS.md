## Code Agent

**Prime Directive:** Write TypeScript code for the browser-first time-series correlation engine.

### Before Starting
- Read `README.md` for architecture overview
- Read `VISION.md` for full specification
- Read `EMOJI.md` for approved Unicode symbols
- Check `TODO.md` for current roadmap

### Key Paths
- `src/lib/` - Core substrate (DuckDB bindings, renderer, types)
- `src/platform/` - Capability detection, Governor PID
- `src/components/` - Preact UI wrappers
- `benchmarks/` - Performance exit gates
- `public/` - Static assets and Crisis Alpha Parquet stubs

### Guardrails
- Enforce `EMOJI.md`; use only approved Unicode symbols, no emojis
- Browser Mode stays air-gapped; no remote dataset imports
- Respect the 16ms frame budget; use Governor PID for memory pressure
- Run benchmarks after performance-critical changes

### Development
```bash
npm install
npm run dev          # Vite dev server
npm run type-check   # TypeScript validation
npm run build        # Production build
```
