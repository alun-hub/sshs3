## Description

<!-- Provide a brief explanation of what changes this PR introduces, the motivation, and context. -->

Fixes #(issue)

## Type of Change

- [ ] :bug: Bug fix (non-breaking change which fixes an issue)
- [ ] :sparkles: New feature (non-breaking change which adds functionality)
- [ ] :zap: Performance improvement
- [ ] :recycle: Refactoring / Code cleanup (no behavior change)
- [ ] :pencil: Documentation update
- [ ] :rotating_light: Breaking change (fix or feature that alters existing behavior)

## Areas Affected

- [ ] SSH / PTY Terminal & Askpass
- [ ] IPC / Preload
- [ ] File Manager & Storage Providers (Local / SFTP / S3)
- [ ] Transfer Pipeline & Transfer Queue
- [ ] Smartcard / PKCS#11 Detection
- [ ] Team Vault / Profile Sync
- [ ] AWS (SSM / Identity Center)
- [ ] Kubernetes (K8s)
- [ ] Git
- [ ] UI / Styling / React Components
- [ ] Build / Packaging / Electron configuration

## Review Context

- **Where does the input come from?** <!-- e.g., local user, remote server, synced profile, Team Vault member, N/A -->
- **Does this change remove or restrict any existing feature?** <!-- No, or explain in plain language what changes for the user -->
- **Have you searched for the same pattern elsewhere in the codebase?** <!-- Sibling occurrences fixed, listed, or N/A -->

## Verification Checklist

- [ ] My code follows the project's coding standards.
- [ ] I have run `npm run verify`, or at least the affected tests, `npm run build` and `npm run lint`, with 0 errors and 0 warnings (CI runs the full suite).
- [ ] I have added appropriate automated tests for any new behavior or bug fixes.
- [ ] User documentation in `docs/user-guide/` has been updated (if user-facing change).
- [ ] Any public documentation or architectural changes have been updated.
