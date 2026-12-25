# Poyara CRM web preview (AI Studio import)

Node.js 24+ is recommended for built-in SQLite. From this folder: `npm ci`, `npm test`, `npm run lint`, `npm run build`, `npm run dev`. Browse `http://127.0.0.1:3000`.

This is a **localhost-only prototype**, not an authenticated production CRM. It must not be deployed to a public host or used with real customer data until authentication, per-record authorization, encrypted transport, private-notebook access controls, and storage/export policies have been implemented. The supplied `/api/auth/session` route is only a prototype user-profile selector, not verified identity. No Gemini key is included; if one is configured locally, never pass real customer text without consent. The supplied personal identity and CRM/receipt seeds have been removed.

The original native Android project remains untouched at repository root. The separate `android-poyara-crm/` user-interface prototype uses its own package ID to avoid overwriting the established APK. It has no default remote endpoint and should only be configured after an owned, secured HTTPS deployment is available.
