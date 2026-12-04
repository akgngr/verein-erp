# Ordvexa Life connectivity webhook

- Enable CRM and configure the same randomly generated secret (at least 32 bytes) in the Verein ERP runtime and the Ordvexa Life sender/worker. Keep it in the runtime's secret store, not in Git.
- Target: `POST /api/webhooks/ordvexa-saas`. Only this exact POST is rewritten to the generated CRM route without an interactive login. The CRM module gate still applies.
- The receiver checks the HMAC-SHA256 of the original request bytes and requires the event header to match the signed event. A successful `SAAS_ERP_SYNC_TEST` returns 200 with a constant log marker: `[ordvexa-saas] Signed connectivity test received`.
- From Ordvexa Life's platform admin, send one connectivity test and verify the marker in the ERP logs. A queued job alone does not prove delivery. The receiver logs no payload, identifiers or credentials.
- Other signed lifecycle events intentionally return 503 until the follow-up CRM processing is available. Do not enable lifecycle delivery for real households on this receiver yet. This step does not persist data, run campaigns, or enforce replay protection for future state-changing events.
