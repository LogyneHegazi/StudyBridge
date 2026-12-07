# UC4 API contract

Both endpoints require `Authorization: Bearer <JWT>`. Tutor access comes from ownership of the associated tutoring listing.

## GET /api/session-requests/incoming

Returns HTTP 200 and `{ "requests": [...] }`, newest requests first by creation time. Each request retains its existing fields, including `_id`, `slotId`, `status`, `message`, `scheduledAt`, `createdAt` and `updatedAt`. The populated `student` has `_id`, `name` and `email`, or can be null. The populated `listing` has `_id`, `title`, `subject` and `mode`.

Two fields are added.

- `scheduledEndAt` is an ISO timestamp from a valid saved interval or, for a legacy request, a valid original slot whose start matches the request. It is `null` when the interval cannot be verified. All date fields are serialized as ISO timestamps.
- `version` is the numeric revision of the request. Older records with no version are returned as version zero.

A request with a missing or invalid slot can still show a verified stored end. A request whose listing no longer exists or has stopped matching the signed-in tutor is omitted.

## PATCH /api/session-requests/:id/status

Send `Content-Type: application/json` and the following body. Copy the three expected fields from the same request row the tutor acted on.

```json
{
  "status": "Accepted",
  "expectedSlotId": "000000000000000000000004",
  "expectedStatus": "Pending",
  "expectedVersion": 2
}
```

`id` and `expectedSlotId` are 24-character hexadecimal MongoDB IDs. `expectedStatus` is one of `Pending`, `Accepted`, `Rejected`, `Cancelled`, or `Completed`. `expectedVersion` is a nonnegative safe integer. The target `status` must be `Accepted`, `Rejected`, or `Completed`.

| Current status | Target status | Requirement |
|---|---|---|
| Pending | Accepted | Active listing, original slot matching the request interval, server time before the start, and no conflict inside the approval transaction |
| Pending | Rejected | Can be rejected after its start time or when the slot is missing |
| Accepted | Completed | Verified stored or legacy interval and server time at or after the end |

HTTP 200 returns `{ "message": "Request accepted successfully.", "request": { ... } }`. The message uses the lowercase target status. `request` contains the updated SessionRequest fields, with `listing` and `student` as IDs, plus `scheduledEndAt` and the new `version`. The revision advances on every successful tutor status update, student reschedule, and student cancellation.

Errors return `{ "message": "<description>" }`.

| HTTP status | Meaning |
|---|---|
| 400 | Invalid ID, target status, expected fields, or transition |
| 401 | Missing or invalid JWT |
| 403 | The signed-in user does not own the request's listing |
| 404 | The request or its listing no longer exists |
| 409 | Stale request, unavailable or inconsistent slot, expired request, premature completion, or booking conflict |
| 500 | Unexpected server error |
| 503 | Booking transactions are unavailable or the result of committing could not be confirmed. Refresh before trying again. |

The Incoming Requests screen sends the full revision-aware payload. It refreshes the row after a stale or unconfirmed action and waits for the tutor to decide whether to act again with the current values.

## Booking protection and legacy requests

UC4 initializes one guard document per tutor in `tutorbookingguards`. The guard uses the tutor ID as its built-in unique `_id`. Every approval attempt first increments that guard inside a snapshot transaction, then reads the request and listing, checks authorization, revision, timing and conflicts, and writes the new status, end and revision with the same MongoDB session. Competing attempts for one tutor must write the same document. A write conflict lets the driver retry the transaction from the guard write with a fresh snapshot. An aborted attempt rolls back its transactional writes, and the API reports success only after commit. The guard remains as a coordination record after commit or abort. It has no lock flag or expiry. [MongoDB driver transactions](https://www.mongodb.com/docs/drivers/node/current/crud/transactions/) · [MongoDB write conflicts](https://www.mongodb.com/docs/manual/core/transactions-production-consideration/)

`Pending`, `Accepted`, and `Completed` reserve the exact listing and slot. `Accepted` and `Completed` also participate in overlap checks across the tutor's listings. Intervals that touch at one endpoint are allowed. `Rejected` and `Cancelled` release their reservation. UC4 leaves competing pending requests for the tutor to decide. Existing duplicate reservations for a slot must be resolved before a pending request for that slot can be accepted.

The optional `SessionRequest.scheduledEndAt` is saved when UC4 accepts or completes a request with a verified interval. A stored end must be later than the saved start. Legacy requests fall back to the original slot only when its start matches the saved start and its end is valid. A legacy booking with a start at or after the proposed end cannot overlap, and a verified historical booking with an end at or before the proposed start can be cleared. A damaged candidate with an unknown end and a start before the proposed end still blocks approval, even when marked `Completed`. A historical status alone gives no reliable bound on its end.

UC5 now copies the new slot end when rescheduling, and its reschedule and cancel writes match and increment the same request revision. A concurrent UC5 edit of the request being approved therefore causes a write conflict or a stale-action response. Cross-controller coordination across different documents still requires the adoption below.

## Teammate integration

| Owner | Required integration |
|---|---|
| Yuanna · UC3 | Creation already uses the tutor guard, checks all reserving statuses, and stores both slot bounds and the tutor notification in one transaction. Keep that transaction when changing the booking path. Subject search and filtering remain separate. |
| Nour · UC5 | Rescheduling and cancellation already share the tutor guard, recheck the request revision and use the same session for validation, booking and notification writes. Rescheduling checks exact-slot reservations and stores the new interval. Cancellation preserves the historical interval. The upcoming reminder scheduler is still to be implemented using the notification service and tutor guard. |
| Sama · UC2 | Use the same tutor guard around listing or slot edits, deactivation, reactivation and deletion. Re-read the listing and affected bookings in the transaction, preserve existing slot IDs for unchanged slots, and preserve booked intervals and their listing relationships. Prevent hard deletion of a listing with bookings whose ownership or schedule must be retained, or agree on an alternative with the team before enabling it. Until UC2 joins the guard, approvals can race with listing edits and a deleted listing can hide historical bookings from tutor-scoped checks. |

UC4 serializes approvals across every listing still linked to the tutor. UC3 and UC5 take the same tutor guard for exact-slot reservations and releases. Their request endpoints still allow a different time slot that overlaps an accepted booking to become pending. UC4 checks tutor-wide overlaps at approval. A database-wide index and coordination with UC2 listing edits remain outstanding. UC5 protects changes that occur after the server reads the request. Its current payload does not supply a browser-observed revision. [Notification API and integration instructions](./NOTIFICATIONS.md)

## Deployment and exact-slot index

Approvals require a transaction-capable MongoDB deployment, such as a replica set or suitable sharded cluster. Verify the server version, feature compatibility, topology, collection permissions, and transaction support in staging. The backend needs permission to create or use `tutorbookingguards` and update guards. Its built-in `_id` index is sufficient for the Phase 3 guard. A standalone server cannot approve requests through this endpoint. [MongoDB deployment requirements](https://www.mongodb.com/docs/manual/core/transactions-production-consideration/)

The exact-slot unique index is deferred until the deployment and existing data can be checked. Confirm partial filter support for `$in` and any shard-key prefix requirements. In staging, run this read-only audit against the model's default collection. Review conflicting IDs with the team and get approval for any corrections, then recheck while reservation writes are paused or coordinated. [Partial indexes](https://www.mongodb.com/docs/manual/core/index-partial/) · [Sharded unique-index restrictions](https://www.mongodb.com/docs/manual/core/sharded-cluster-requirements/)

```js
db.sessionrequests.aggregate([
  { $match: { status: { $in: ['Pending', 'Accepted', 'Completed'] } } },
  { $group: { _id: { listing: '$listing', slotId: '$slotId' }, count: { $sum: 1 }, requests: { $push: '$_id' } } },
  { $match: { count: { $gt: 1 } } }
]);
```

After deployment approval, build and verify a unique index on `{ listing: 1, slotId: 1 }` with the same reserving-status filter as `partialFilterExpression`. Update UC3 and UC5 to handle duplicate-key errors as reservation conflicts before rollout. Verify that transitions to `Rejected` and `Cancelled` allow a fresh reservation. Phase 3 runs no migration or index build against existing booking data.

## Database integration verification

Run these from the repository root on Windows.

```powershell
node --test --test-isolation=none backend/tests/*.test.js
node backend/tests/liveFinalAudit.js
npm.cmd --prefix frontend run build
npm.cmd --prefix frontend run lint
npm.cmd --prefix backend audit
npm.cmd --prefix frontend audit
git diff --check
```

The reusable live audit reads `MONGODB_URI` from `backend/.env`. It verifies a random audit namespace before loading the backend, starts the real server on an ephemeral loopback port, and uses temporary accounts and a generated `JWT_SECRET`. It checks startup, health, indexes, booking and notification behavior, and UC2 and UC6 regression routes. It drops only recognized collections in the verified audit namespace and checks cleanup. The connection needs permission to create and drop collections and build indexes there. No shared booking indexes or migrations are performed. Production startup uses the existing `MONGODB_URI`, `JWT_SECRET`, and optional `PORT`.

Use a disposable database on a transaction-capable replica set with separate test configuration, application-issued tutor/student JWTs, and clean fixtures for each scenario. Use future slot times relative to the backend clock and different slot IDs and listings for overlap tests. Use two independent clients or backend processes for parallel calls. After each case, read the committed requests and guard state directly.

| Scenario | Expected result |
|---|---|
| Parallel approvals for identical, partially overlapping, or contained intervals across two listings for the same tutor | Exactly one HTTP 200 and one 409, with exactly one committed acceptance. Repeat with and without an existing guard to cover initialization. |
| Parallel approvals for consecutive intervals such as `[10:00, 11:00)` and `[11:00, 12:00)` | Two HTTP 200 responses and two committed acceptances. Repeat overlapping intervals for different tutors and expect both to succeed. |
| UC5 wins a race with acceptance for the same request | Pause approval after its transactional read in a test harness, commit reschedule or cancellation, and resume approval. Expect 409 and the UC5 state and revision to survive. Reschedule away and back, then submit the original payload and expect 409 again. |
| Retry and rollback | Induce a transient write conflict on the test replica set or use its test failpoints. Confirm a fresh attempt rechecks the revision and expiry. Force an abort after the request write and confirm status, end time, request revision and guard increment did not commit. A subsequent clean approval should succeed. |
| Legacy and damaged intervals | Verify fallback for a matching legacy slot, rejection for an unresolved potentially overlapping booking, and successful approval when a verified historical end is before the new start. Check that a stored end survives slot edits for completion. |
| Standalone MongoDB | Expect HTTP 503 and no changed booking status, revision or end. Verify that an ambiguous commit error on a replica set gives a controlled response and refresh reveals the persisted state. |
