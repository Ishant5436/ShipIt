# ShipIt integrations

Open **Dashboard → Import CSV & API settings**. Generate a key and store it in your server's secret manager. ShipIt stores its hash. Replacing or revoking the key invalidates the previous one immediately. Each account has one key. Magic links cannot create keys.

## Shipment API

Send `Authorization: Bearer <key>` over HTTPS. The API follows account permissions. Administrators can see all shipments.

- `GET /api/v1/shipments` returns a `shipments` array of status summaries with route, next milestone, open issue count and ETA. Financial values and files are excluded.
- `POST /api/v1/shipments` creates a shipment for an exporter or administrator. Send JSON with the fields below. The response contains `id` and `code`. Supply an `Idempotency-Key` header of 1–128 characters to retry the same input safely. Reusing a key with different details returns 409. Without a key each request creates a new shipment.
- Errors include an `error` message. Check for HTTP 400 on invalid data, 401 on an invalid key and 403 on insufficient permissions.

```json
{
  "title": "Textiles",
  "origin": "Mundra",
  "destination": "Dubai",
  "mode": "sea",
  "incoterm": "FOB",
  "cargo": "Cotton, packed",
  "etd": "2027-02-12T10:00:00Z",
  "cutoff": "2027-02-10T10:00:00Z",
  "currency": "USD"
}
```

## CSV

Download the [template](../public/shipments-template.csv) and replace its sample row. Use the nine headers shown, ISO times with offsets, and sea, air or road for mode. Accepted Incoterms are FOB, CIF, EXW, CFR, DAP and DDP. The importer validates all 1–25 rows before creation. The file limit is 256 KB. If a write fails, earlier shipments remain. Resubmit the same rows in the same order to resume and reuse completed shipment codes. Changing any row or its position starts a new batch. To intentionally create an identical shipment, use the new shipment form or the API with a fresh key.

## Signed webhooks

The installation operator sets `SHIPIT_WEBHOOK_URL` to a trusted HTTPS endpoint and `SHIPIT_WEBHOOK_SECRET` to a random secret of at least 32 characters. Redeploy after configuration. Leaving either unset disables delivery. This receiver gets shipment audit events across the installation.

Each POST contains `id`, `shipmentId`, `action` and `at` (ISO time). Examples of actions include `shipment.created`, `document.uploaded`, `task.acknowledged`, `service.awarded` and `milestone.done`. Verify the `X-ShipIt-Signature` header against `sha256=` followed by the lowercase hex HMAC-SHA256 of the raw request bytes using the signing secret. Compare in constant time, deduplicate by event ID, and return a 2xx response within three seconds. ShipIt queues event metadata in MongoDB and attempts immediate delivery. The scheduled agent tick retries up to ten due events per run, with increasing delays capped at one day. The queue is scoped to the destination URL. Delivery can repeat, so store processed event IDs on the receiving side.
