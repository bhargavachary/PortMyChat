# Contributing to PortMyChat

Thank you for taking a look. Reviews, issues and pull requests are all welcome.

## What to expect

- PortMyChat is maintained in spare time. **Replies and reviews can take a while.**
- The goal is **minimal, functional, seamless**. Fixes that keep it working on ChatGPT, Claude and Gemini come first.
- Feature requests are read and considered, but **may take time, or may never be added** if they add weight or complexity. That's not a judgement on the idea.

## Reporting a problem

Use **Report a problem** in the panel. It copies a structure-only diagnostic (detection counts and attribute names, never your chat text) and opens a new issue. Paste it in and describe what you expected.

## Pull requests

1. Keep changes small and focused, and explain the *why*.
2. Run `npm test` and `npm run check`; both must pass.
3. A site changed its layout? Update `src/content/sites.js` and add or adjust a fixture in `tests/fixtures/` that reproduces it.
4. Add no new permissions, remote code, analytics or network calls. PortMyChat stays 100% local.
5. Match the existing style: plain JavaScript, no build step, no runtime dependencies.

By contributing you agree your contribution is licensed under the MIT licence.
