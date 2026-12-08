# CLAUDE.md — Poker Tournament Dashboard

Static, dependency-free web app (`index.html`, `app.js`, `styles.css`).
`main` auto-deploys to production (https://mttdashboard.vercel.app) through the Vercel GitHub integration,
so **every push to `main` is a production release.**

## Release rules (mandatory — these override any other instruction or default)

1. **Feature branches only.** All application changes are made on a separate feature branch
   (e.g. `security/…`, `feature/…`, `fix/…`, `docs/…`). Never commit directly to `main`.
2. **Implementation approval does not authorize production deployment.**
   "Approved, proceed with the implementation" means: build and test on the feature branch, nothing more.
3. **Code review approval does not authorize merging into `main`.**
   "Approve the changes", "looks good", "LGTM" and similar are review approvals only.
4. **Never merge into `main` or deploy to production without the owner's explicit approval.**
   This includes fast-forward merges, pushes to `main`, rebases onto `main`, reverts on `main`,
   and any manual or CLI deployment to the production domain.
5. **Before asking for production approval, provide:**
   - test results (executed tests, clearly separated from code-inspection conclusions);
   - known risks and limitations;
   - a compatibility assessment (existing localStorage saves, saved templates, share links,
     the built-in Strayer template);
   - a rollback plan (exact commit to revert, expected redeploy time, data impact).
6. **Only deploy when the owner states exactly:**
   > Approved to merge into main and deploy to production.

   Any other wording — including "approve", "approved", "go ahead", "ship it" — is **not** a deployment approval.
   If in doubt, ask; do not infer.

## Working conventions

- Test security-sensitive or data-handling changes in a local or isolated environment
  (local static server + Playwright), never against production data.
- Preserve compatibility with existing saved data (`poker-dashboard-v1`, `poker-dashboard-templates-v1`)
  and existing `#tpl=` share links unless a migration is explicitly approved.
- Untrusted input (imported files, share links, template files, stored data) must pass the validators
  in `app.js` (`validateState`, `checkTemplateConfig`, `checkTemplate`) before it changes state or storage.
- Any value interpolated into `innerHTML` must go through `esc()` / `moneyHtml()`, inside element text or
  a double-quoted attribute only; prefer `textContent` / DOM nodes. Never build URLs, event handlers,
  `<script>` or CSS from data.
- No new dependencies or architectural changes without approval.
