# Poyara CRM — shared team pilot (source only)
This is a separate preview alongside the existing native Android application. It has not been released, deployed, or connected to actual customer data.

## Local review
Node 24, npm ci, npm run lint, npm test, npm run build.
Create an isolated directory for POYARA_DATA_DIR. Set POYARA_OWNER_EMAIL, POYARA_OWNER_NAME and POYARA_OWNER_PASSWORD (at least 12 characters) securely in the local environment, then run npm run setup:owner once. Unset password afterwards. npm run dev opens the loopback preview; npm start serves a built preview. Never commit actual data, database, or secrets.

The owner creates member accounts and grants viewer/editor/admin rights to notebooks or projects. A notebook-level grant is inherited by its projects; project-only membership cannot read sibling projects or notebook-level records. Private notebooks are accessible only to their individual owner. Contact, receipt, follow-up, interaction, call and export routes enforce permissions server-side. Browser state is not persisted as a local cache. The team state is refreshed on save and via authenticated polling.

Import selected phone contacts from the Android system picker (one at a time), the supported web contact picker, or manual selection. Review the list, choose a writable destination, and confirm. Duplicate canonical phones are skipped within that destination; distinct projects remain separate. No automatic phone-book sync.

## Before shared testing
A single SQLite server is sufficient for a small-team pilot, but the actual shared server requires an owned HTTPS host, backups, monitored rate limiting, account recovery/provisioning and environment configuration. Server binds loopback only. Set POYARA_PUBLIC_ORIGIN to the exact owned HTTPS origin (no trailing slash) and configure the reverse proxy to preserve Host. Configure that same origin in the Android preview build. Do not use a real database or exposed test server before security and device review. The original native application and its data remain separate. No native database migration, APK, release, or public deployment has been performed. Group voice, offline shared cache, and native/web data migration are deferred. External AI extraction is off by default; server-side configuration and explicit consent are required before sending data to an external AI provider.
