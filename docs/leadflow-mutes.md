# LeadFlow number mutes

LeadFlow stores muted phone numbers in its Turso database. The Hina gateway accepts an immediate authenticated update and also fetches the complete list from `GET /api/leadflow?action=hina-mutes-feed` every 15 seconds. The feed uses the existing shared gateway token (`LEADFLOW_GATEWAY_TOKEN` in Hina, `HINA_GATEWAY_TOKEN` in LeadFlow). No new secret is needed.

Deploy the LeadFlow backend first. Then update the Hina service on the VPS and restart it. On startup Hina fetches the list before connecting to WhatsApp. If the initial fetch fails, Hina does not send automatic replies and retries periodically. A later fetch failure retains the last valid list. Muting a number does not change its LeadFlow lead record or WhatsApp contact state; removing it from the list does not override an independent Human Takeover.

The optional `LEADFLOW_MUTES_URL` overrides the production feed URL for another environment. It must be an HTTPS URL with `action=hina-mutes-feed`. Once Hina is running, test a number through the LeadFlow Automasi panel and check the response before relying on the control for live conversations.
