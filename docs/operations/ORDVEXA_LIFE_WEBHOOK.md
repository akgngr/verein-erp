# Ordvexa Life webhook

## Connection

- Enable CRM and Accounting. Configure the same randomly generated secret (at least 32 bytes) as `ORDVEXA_ERP_SAAS_WEBHOOK_SECRET` in the Verein ERP runtime and in the Ordvexa Life sender/worker. Keep it in the runtime's secret store, not in Git.
- Target: `POST /api/webhooks/ordvexa-saas`. Only this exact POST is rewritten to the generated CRM route without an interactive login. The CRM module gate still applies.
- The receiver checks the HMAC-SHA256 of the original request bytes and requires the `X-Ordvexa-Event` header to match the signed event. A successful `SAAS_ERP_SYNC_TEST` returns 200 with a constant log marker: `[ordvexa-saas] Signed connectivity test received`.
- From Ordvexa Life's platform admin, send one connectivity test and verify the marker in the ERP logs. A queued job alone does not prove delivery. The receiver logs no payload, identifiers or credentials.

## Lifecycle processing

Events: `SAAS_USER_SIGNUP`, `SAAS_TRIAL_STARTED`, `SAAS_SUBSCRIPTION_UPDATED`, `SAAS_PAYMENT_FAILED`, `SAAS_SUBSCRIPTION_CANCELED`, `SAAS_HOUSEHOLD_ERASED`.

Contract fields: `eventType`, `householdId`, `occurredAt` (ISO with milliseconds), and the optional `eventId`, `householdName`, `userEmail`, `planTier` (`FREE|PLUS|FAMILY`), `billingInterval` (`MONTHLY|YEARLY`) and `status` (`TRIALING|ACTIVE|PAST_DUE|CANCELED`). A value outside the contract returns 400.

- Each household is stored as an accounting customer contact with external reference `ordvexa:<householdId>`, plus its CRM contact (`sourceModule = accounting`). Repeated events update the same contact. The contact never receives a second customer number.
- Exactly-once: the delivery id is taken from `eventId`, then from the `X-Ordvexa-Delivery` header, then from the body hash. Each id is stored in `crm_inbound_events`. A retried delivery answers `{ "ok": true, "duplicate": true }` and writes nothing.
- Stage: `TRIALING` → Lead, `ACTIVE`/`PAST_DUE` → Customer, cancellation → Inactive. Each event adds a timeline entry.
- `SAAS_PAYMENT_FAILED` also creates a follow-up due two days later.
- `SAAS_HOUSEHOLD_ERASED` (GDPR erasure): the CRM contact is deleted, including its timeline and follow-ups. The accounting contact is anonymised (`#<number>`, no e-mail/phone/address, inactive, external reference removed). Booked documents keep their contact link because of retention duties.
- The receiver answers 503 when Accounting is not usable or storage fails, so the sender retries. The log only shows fixed markers.

## Segments and campaigns

Segment tags are derived from the subscription state on each event. Manually added tags are kept.

| Segment | Tag |
| --- | --- |
| Trial / active / past due / canceled | `ordvexa-trialing`, `ordvexa-active`, `ordvexa-past-due`, `ordvexa-canceled` |
| Billing interval | `ordvexa-monthly`, `ordvexa-yearly` |
| Plan | `ordvexa-free`, `ordvexa-plus`, `ordvexa-family` |

- **Recipients:** in bulk mail and workflows, choose the source **Ordvexa Life customers** and an optional segment filter. Placeholders: name, customer number, plan.
- **Opt-out:** contacts tagged `ordvexa-mail-optout` are always excluded. Only send newsletters to contacts with documented consent. Transactional mails (welcome, trial end, payment) do not need it.
- **Workflow trigger:** *When an Ordvexa Life customer has a subscription event* (`crm.ordvexa_lifecycle`). It offers filters on event, status, plan and billing interval, and the variables `customer.name`, `customer.email` and `customer.number`.

Recipes:

1. **Welcome:** trigger with event = Registration → send to `{{customer.welcomeEmail}}`.
2. **Trial ending:** trigger with event = Trial started → wait 11 days → send to `{{customer.trialReminderEmail}}`.
3. **Payment reminder:** trigger with event = Payment failed → send to `{{customer.paymentReminderEmail}}`. The CRM follow-up from the same event stays with the team.

The workflow resolves these addresses when the mail step runs. Inactive contacts and contacts
tagged `ordvexa-mail-optout` cannot be mailed through these variables. A trial reminder requires
the customer to still be trialing, and a payment reminder requires the current past-due segment.
An ineligible address leaves the e-mail action without a valid recipient, so it records
`MAIL_RECIPIENT_INVALID` without attempting SMTP. Use the guarded recipient variables in the
drafts and confirm both eligible and ineligible test contacts before enabling the workflows.

### Message templates

Create these as drafts in the campaign editor. For the monthly newsletter, use
**Ordvexa Life customers** as the recipient source and preview the list with a test contact.

Link customers to Ordvexa Life using the configured product URL.

| Draft | Subject (German) | Body (German) |
| --- | --- | --- |
| Welcome | Willkommen bei Ordvexa Life | Dein Konto ist bereit. Melde dich an, um Dokumente abzulegen und Fristen im Blick zu behalten. |
| Trial reminder | Deine Ordvexa-Life-Testphase endet bald | Öffne die Abrechnungseinstellungen in Ordvexa Life. Dort findest du das genaue Enddatum und deine Tarifoptionen. |
| Payment reminder | Bitte prüfe deine Zahlungsdaten | Eine Zahlung für Ordvexa Life ist fehlgeschlagen. Prüfe deine Zahlungsdaten in den Abrechnungseinstellungen. |
| Monthly updates | Neues bei Ordvexa Life | Diesen Monat neu: [Funktion und Nutzen]. In Arbeit: [Ausblick]. Deine Einstellungen für Produkt-E-Mails kannst du jederzeit ändern. |

For monthly updates, keep the draft separate from transactional workflows and select only
contacts with recorded marketing consent. Include the approved unsubscribe footer.
