# Booking notifications

Notifications are stored in their own MongoDB collection. Each document contains an ObjectId `_id`, `recipient` (User ID), `sessionRequest` (SessionRequest ID), `type`, `title`, `message`, `requestVersion` (nonnegative integer), `eventKey` (internal identifier), `readAt` (nullable date), and immutable `createdAt`. An unread record has `readAt: null`. Messages identify the listing and scheduled start in UTC. The service copies no email addresses, student messages, or credentials.

| Event type | Recipient | Controller operation | Transaction |
|---|---|---|---|
| `SESSION_REQUESTED` | Listing tutor | `sessionRequestController.createSessionRequest` | Tutor guard |
| `SESSION_ACCEPTED` | Request student | `tutorRequestController.updateRequestStatus` to Accepted | Tutor guard |
| `SESSION_REJECTED` | Request student | `tutorRequestController.updateRequestStatus` to Rejected | Booking and notification |
| `SESSION_COMPLETED` | Request student | `tutorRequestController.updateRequestStatus` to Completed, with a review prompt | Booking and notification |
| `SESSION_RESCHEDULED` | Listing tutor | `sessionRequestController.rescheduleSessionRequest` | Tutor guard |
| `SESSION_CANCELLED` | Listing tutor | `sessionRequestController.cancelSessionRequest` | Tutor guard |
| `SESSION_REMINDER` | Student or tutor derived from the request | Nour's future scheduler | Tutor guard recommended |

## API

Every route requires `Authorization: Bearer <JWT>`. There is no public creation endpoint. The routes require a valid ObjectId in the authenticated identity. IDs are serialized as strings and dates as ISO strings.

| Method and path | Request | HTTP 200 response |
|---|---|---|
| `GET /api/notifications` | Optional `limit` from 1 to 50, default 20. Optional `before` equal to a `nextCursor` from the list. | `{ "notifications": [...], "nextCursor": "<id>" }`. Each item exposes `_id`, `sessionRequest`, `type`, `title`, `message`, `requestVersion`, `readAt`, and `createdAt`. An exhausted list has `nextCursor: null`. |
| `GET /api/notifications/unread-count` | No body or query parameters. | `{ "unreadCount": 2 }` |
| `PATCH /api/notifications/:id/read` | No body. `:id` is the notification ID. | `{ "notification": { "_id": "<id>", "readAt": "<ISO timestamp>" } }` |
| `PATCH /api/notifications/read-all` | No body. | `{ "updatedCount": 2 }`. This counts records changed by the call. |

Lists sort by descending `createdAt` and then descending `_id`. Pagination and read operations are scoped to the signed-in recipient. Repeated single reads return the original `readAt`. A repeated bulk read returns zero if no new unread records arrived. Both preserve `createdAt`.

Errors have the shape `{ "message": "..." }`. HTTP 400 covers malformed IDs and limits. HTTP 401 covers missing or invalid authentication. HTTP 404 covers a missing notification or cursor, including IDs owned by another user. HTTP 500 covers an unexpected storage error without database details.

## Transaction and duplicate handling

`notifyBookingEvent({ requestId, type, audience?, reminderKey? }, session)` is an internal async service. Pass an active MongoDB transaction session and await the promise. The service reads the booking and listing with that session, checks the event against the saved status, and verifies the derived recipient exists. A failure propagates to the caller so the booking and notification roll back together.

Creation, acceptance, rescheduling and cancellation take the same tutor guard before reading booking availability or writing the reservation. Rejection and completion use a transaction for the request and notification writes. All six operations send success after commit. An unavailable transaction or unconfirmed booking commit returns HTTP 503. Browse Listings and My Sessions refresh the student's sessions before enabling another attempt after an ambiguous response. UC4 refreshes its incoming requests. None of these pages automatically resubmits a mutation.

The database enforces a unique `eventKey` consisting of the request ID, event type, request revision and recipient ID. A reminder also includes the scheduled start and a stable reminder key. Upsert with insert-only fields preserves the original creation and read timestamps on retries. Distinct revisions allow multiple legitimate reschedule notifications for one request.

## Deployment

Use the existing MongoDB URI and JWT configuration. Booking mutations that produce notifications require a transaction-capable deployment. The backend initializes the notification indexes before it starts listening. The deployment account needs permission to initialize the collection and indexes. Provision them before switching traffic if the runtime account has limited privileges. Verify the following definitions in the target database.

- Unique `{ eventKey: 1 }` for deduplication.
- `{ recipient: 1, createdAt: -1, _id: -1 }` for paginated retrieval.
- `{ recipient: 1, readAt: 1 }` for unread counts and bulk updates.

No booking migration or backfill is required. Existing bookings produce notifications on subsequent supported status changes.

## Phase 6 frontend

Sign in and select **Notifications** in the header. The route is protected. The page uses `nextCursor` as `before` for **Load More** and keeps one card per notification ID. **Refresh Notifications** reloads through the oldest card already loaded so the current history remains visible. **Mark as read** applies the server's timestamp to the card. **Mark all as read** reloads the visible history and uses the backend operation for unread notifications on other pages.

A token-keyed React provider shares the unread count with the header. It checks the count on sign-in, every 30 seconds while visible, and on window focus. A read operation immediately requests the latest count and supersedes any earlier count request. The provider and page abort requests and reset state when the session changes. A notification API 401 hides the count and cards and prompts the user to sign in again.

Tutor booking events link to **Incoming Requests**. Student booking events link to **My Sessions**, where the existing review action remains available. Reminder notifications omit a destination because the API does not expose which booking role received them.

For Logyne, StudyBridge still stores JWTs in local storage and checks the saved token when the app opens. Notification API 401 handling is local to notifications. App-wide session expiry, token renewal, and the storage strategy remain UC1 responsibilities.

## Booking integration and ownership

UC3 saves the selected start and end and checks exact-slot reservations using the shared `Pending`, `Accepted`, and `Completed` policy. UC5 rescheduling saves the new slot, start, end, pending status and revision together. Cancellation preserves that interval for history. Both compare the revision first seen by the operation with the guarded read, then match it in the write. A changed request returns HTTP 409. An existing future request whose listing was deleted can still be cancelled by its student. The server verifies the orphan inside a transaction and preserves the history and revision. It skips the tutor notification because the trusted recipient no longer exists in the booking relationship. Existing success response fields are preserved.

For future booking changes, await `notifyBookingEvent({ requestId, type }, session)` immediately after the guarded mutation and propagate a notification failure so both writes roll back. Keep the tutor guard around changes affecting availability for other booking requests. The shared guard and exact-slot check are already adopted in UC3 and UC5. The outstanding UC2 work is to use the same guard for listing edits and deletion while preserving existing booking relationships and unchanged slot IDs. The optional database-wide exact-slot index remains deferred.

## Nour's reminder scheduler

1. Select accepted bookings in the intended upcoming window. Keep the request ID, revision and scheduled start from that selection, and resolve the listing's tutor for the guard key.
2. Run delivery in `withTutorBookingTransaction(tutorId, async session => { ... })`, the same guard that rescheduling and cancellation now use. Within that callback, reload the request and listing using the session. Verify the owner, accepted status, selected revision, original scheduled start, and that the reminder is still due and the session has not started at the current server time. Skip the delivery if any check changed.
3. For each recipient role that should receive the reminder, call and await `notifyBookingEvent({ requestId, type: eventTypes.REMINDER, audience: 'student', reminderKey: '24h' }, session)`. Use `audience: 'tutor'` to notify the listing owner. Use a stable lower-case reminder key for each lead time such as `24h` or `1h`. The service resolves actual user IDs from the database.
4. Re-running a job for the same recipient, revision, start and lead time reuses the existing event key. A reschedule changes the revision and scheduled start, so a new accepted occurrence can receive its own reminder. Re-read the booking and notification state after an unconfirmed commit before scheduling another attempt.
