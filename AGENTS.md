# PortMyChat — Agent Guidance & Non-Negotiable Guardrails

- Parent ecosystem rules: `/Users/bhargav/ProjectsSpace/AGENTS.md`, `/Users/bhargav/ProjectsSpace/_workspace/README.md`, and `DEOS v1.0`.
- **Local-First & Zero Telemetry:** No backend, no login, no telemetry, and zero outbound requests except user-triggered media fetches (`optional_host_permissions`).
- **No Exact Loading / Session Scraping:** Never read `/api/auth/session` or `/backend-api/` or extract site auth tokens. Use visible-page DOM capture only.
- **Sensitive Data Discipline:** Keep default-ON redaction active across preview, clipboard, exports, print, and stash. Use only synthetic or sanitized fixtures in tests and evidence.
- **Host Isolation:** Build, test, and package on `bhargav-pro`; run independent reviews on `biggyaan-mini`; keep `renu-air` console-only.
