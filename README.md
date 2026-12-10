# Study Bridge



**Course:** Electronic Business Development (BINF 503) · Winter 2026
**Instructor:** Dr. Nourhan Hamdi
**Teaching Assistants:** Mr. Nour Gaser, Mr. Omar Alaa, Ms. Mariam Khalid, Mr. Younes Zied, Mr. Mahmoud Hani

## 1. Team



| Name | Student ID | Tutorial group | GitHub username |
|---|---|---|---|
| Nour Elgazzar | 16008393 | T5 | gazzar807 |
| Ziad Riad | 16005560 | T5 | ziad2244 |
| Yuanna Boules | 16001627 | T5 |yuanna-boules |
| Mira Mahmoud | 16008795 | T5 | miraafandy24-crypto |
| Sama Ashraf | 16003695 | T5 | sama2325 |
| Logyne Hegazi | 17005452 | T8 | Logynehegazi |

## 2. The idea


StudyBridge is a peer-to-peer student tutoring platform built for university students who need academic assistance to connect with peers who can provide tutoring services. Students knowledgeable in specific subjects can create tutoring listings, specify their availability and session mode (Online or On-Campus), and offer sessions to classmates. Students seeking academic help can browse tutors by subject, request sessions, manage or reschedule their bookings, and leave ratings and reviews after completing a session.

## 3. Features

### 3.1 The full product

- Student registration and JWT authentication system.
- Tutor profiles with academic background and subject specialties.
- Tutoring listing creation, editing, deactivation, and deletion.
- Subject-based search and filtering across available tutoring listings.
- Time-slot availability viewing and conflict-checked session requests.
- Tutor dashboard to accept, reject, or mark incoming requests as completed.
- Student booking management to reschedule or cancel upcoming sessions.
- Verified post-session star ratings and written reviews (with edit/delete support).
- Real-time in-app messaging between tutors and students.
- Automated notifications for booking status updates and reminders.
- External calendar synchronization for scheduled tutoring sessions.
- Built-in video conferencing for online tutoring sessions.
- Optional online payment integration for paid tutoring sessions.

### 3.2 The use cases we will build

| # | Use case | What the user does | What they see | What is stored |
|---|---|---|---|---|
| 1 | Registration and login | Registers with full name, email, and password; logs in with email and password | Their home page with their name in the header and access to protected routes | A `User` document with the password hashed via bcrypt |
| 2 | Create and manage tutoring listings | Tutor creates a listing with title, subject, description, mode (`Online`/`OnCampus`), and available time slots; can edit, deactivate, or delete unused listings | Tutor dashboard with their active/inactive listings and live updates in the public catalog | A `TutoringListing` document linked to the tutor's User ID |
| 3 | Request a tutoring session | Student browses listings, filters by subject, selects an available time slot, adds an optional message, and submits a request | Confirmation feedback and the new request listed under "My Sessions" with status `Pending` | A `SessionRequest` document linked to the listing ID, student ID, and slot ID |
| 4 | Accept or reject tutoring requests | Tutor views incoming requests on their dashboard, accepts or rejects `Pending` requests (preventing slot conflicts), and marks `Accepted` sessions as `Completed` | Updated request status badge (`Accepted`, `Rejected`, or `Completed`) reflected for both tutor and student | Updates the `status` field on the target `SessionRequest` document |
| 5 | Reschedule or cancel tutoring sessions | Student opens "My Sessions" and selects a new available slot to reschedule (resetting status to `Pending`) or cancels an upcoming session | Updated schedule time and status (`Pending` or `Cancelled`) without creating duplicate bookings | Updates `slotId`, `scheduledAt`, and `status` on the existing `SessionRequest` document |
| 6 | Submit and manage tutor reviews | After a session is `Completed`, student submits a 1–5 star rating and written comment; author can later edit or delete their review | Review card displayed on the tutor's listing/profile with edit and delete controls for the author | A `Review` document linked to the `SessionRequest` ID, student ID, and tutor ID |

## 4. Who owns what

| Member | Use case |
|---|---|
| Logyne Hegazi | 1. Registration and login |
| Sama Ashraf | 2. Create and manage tutoring listings |
| Yuanna Boules | 3. Request a tutoring session |
| Ziad Riad | 4. Accept or reject tutoring requests |
| Nour Elgazzar | 5. Reschedule or cancel tutoring sessions |
| Mira Mahmoud | 6. Submit and manage tutor reviews |

## 5. Data model

### User

```js
const userSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  password: { type: String, required: true, select: false } // stored hashed, never as plain text
}, { timestamps: true });
```

### Review

```js
const reviewSchema = new mongoose.Schema({
  sessionRequest: { type: mongoose.Schema.Types.ObjectId, ref: 'SessionRequest', required: true, unique: true },
  student: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  tutor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  rating: { type: Number, required: true, min: 1, max: 5 },
  comment: { type: String, required: true }
}, { timestamps: true });
```

### TutoringListing

```js
const tutoringListingSchema = new mongoose.Schema({
  tutor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  title: { type: String, required: true },
  subject: { type: String, required: true },
  description: { type: String, required: true },
  mode: { type: String, enum: ['Online', 'OnCampus'], required: true },
  availableSlots: [{
    startsAt: { type: Date, required: true },
    endsAt: { type: Date, required: true }
  }],
  isActive: { type: Boolean, default: true }
}, { timestamps: true });
```

### SessionRequest

```js
const sessionRequestSchema = new mongoose.Schema({
  listing: { type: mongoose.Schema.Types.ObjectId, ref: 'TutoringListing', required: true },
  student: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  slotId: { type: mongoose.Schema.Types.ObjectId, required: true },
  scheduledAt: { type: Date, required: true },
  message: { type: String, default: '' },
  status: {
    type: String,
    enum: ['Pending', 'Accepted', 'Rejected', 'Cancelled', 'Completed'],
    default: 'Pending'
  }
}, { timestamps: true });
```

## 6. Run it locally

### Prerequisites

- Git, Node.js and npm. Use Node.js **22.12 or later on a supported LTS release**. The locked Vite and Oxlint packages accept `^20.19.0 || >=22.12.0`, and the locked Mongoose package requires Node.js 20.19.0 or later.
- Access to a MongoDB Atlas deployment that supports multi-document transactions, such as a replica set. Booking and notification writes use transactions, so a standalone MongoDB server is insufficient. Create a database user with read/write permission on a dedicated project database and add your current IP to the Atlas project's access list. Copy the Drivers connection string, substitute that database user's credentials and include the intended database name. Use a separate database and fictitious accounts for grading tests. See [Connect to an Atlas cluster](https://www.mongodb.com/docs/atlas/connect-to-database-deployment/) and [MongoDB transaction requirements](https://www.mongodb.com/docs/manual/core/transactions-production-consideration/).

### Clone

```sh
git clone https://github.com/LogyneHegazi/StudyBridge.git
cd StudyBridge
```

### Back end

From the repository root:

```sh
cd backend
npm install
cp .env.example .env
```

On Windows PowerShell, use `Copy-Item .env.example .env` instead of `cp .env.example .env`. If PowerShell blocks `npm.ps1`, use `npm.cmd install`, `npm.cmd start` and `npm.cmd run dev` in the corresponding directories.

Open the new local `backend/.env` and set **only `MONGODB_URI` and `JWT_SECRET`** for basic startup and the six mandatory use cases with **free tutoring sessions**. Set `JWT_SECRET` to a long random value. For example, run `node -p "require('node:crypto').randomBytes(32).toString('hex')"` locally and put the generated value in the file. Keep `.env` private. Git ignores it. Calendar and payments are optional.

| Variable | Required? | Default when omitted or blank | Purpose |
| --- | --- | --- | --- |
| `MONGODB_URI` | Yes | None | Connection string for your transaction-capable database. |
| `JWT_SECRET` | Yes | None | Signs login JWTs and optional Google OAuth state. |
| `PORT` | No | `3000` | Backend HTTP and Socket.IO port. Keep the default for the local frontend, which calls port 3000. |
| `FRONTEND_URL` | No | Local redirect URL `http://localhost:5173` | Overrides the Calendar and Stripe return origin and adds an allowed Socket.IO origin. The socket server already allows local ports 5173 and 5174 on `localhost`. |
| `GOOGLE_CLIENT_ID` | Only for Calendar | Unset | Google OAuth web client ID. |
| `GOOGLE_CLIENT_SECRET` | Only for Calendar | Unset | OAuth web client secret. |
| `GOOGLE_REDIRECT_URI` | Only for Calendar | Unset | Authorized OAuth callback URL. |
| `STRIPE_SECRET_KEY` | Only for payments | Unset | Sandbox secret key from the Stripe dashboard. |
| `STRIPE_WEBHOOK_SECRET` | Only for signed payment webhooks | Unset | Signing secret for the webhook endpoint or local CLI listener. |
| `STRIPE_CURRENCY` | No | `egp` | Stripe payment currency. Keep EGP for the demonstration. |
| `PAYMENTS_ALLOW_LIVE` | No | Disabled | Leave unset or set to `false` for the university demonstration. Never enable live payments for grading. |

Start the backend from `backend/`:

```sh
npm start
```

It listens at `http://localhost:3000`. Before sending grading requests, confirm port 3000 is free and that this checkout's backend started successfully. To verify startup, open `http://localhost:3000/api/health` in a browser or run `curl http://localhost:3000/api/health` (`curl.exe` in PowerShell). Expect HTTP 200 and:

```json
{ "status": "ok" }
```

### Front end

Open a separate terminal at the repository root:

```sh
cd frontend
npm install
npm run dev
```

Open `http://localhost:5173`. Keep the backend running in the first terminal. If Vite uses another port because 5173 is busy, use the printed address and align optional redirect settings with that address. The home heading displays **Study Bridge** and has the ID `project-name`. Sign-in is required for the booking dashboards and other protected pages.

From `frontend/`, use `npm run build` for a production bundle and `npm run lint` for linting. To run the backend automated tests from the repository root, use `node --test backend/tests/*.test.js`. Run `npm audit` in each package directory to check dependencies.

### Optional Google Calendar

Enable the Google Calendar API in your Google Cloud project and create an OAuth web application client. Register `http://localhost:3000/api/calendar/google/callback` as an authorized redirect URI. Set all three `GOOGLE_*` variables with that client and the exact callback URL, then restart the backend and connect Google Calendar from My Sessions. If your OAuth consent screen is in testing mode, add your test account as an allowed test user.

### Optional Stripe sandbox

1. Select a sandbox in the Stripe dashboard and put its test-mode secret key in `STRIPE_SECRET_KEY`. Keep `STRIPE_CURRENCY=egp` or leave it blank. Leave `PAYMENTS_ALLOW_LIVE` unset or false.
2. Install the Stripe CLI, authenticate it to the sandbox with `stripe login`, and start a listener in a separate terminal:

   ```sh
   stripe listen --events checkout.session.completed,checkout.session.async_payment_succeeded --forward-to localhost:3000/api/payments/webhook
   ```

3. Put the signing secret printed by that listener in `STRIPE_WEBHOOK_SECRET`, then restart the backend. Keep the listener running. For a hosted sandbox endpoint, configure the same event types for `/api/payments/webhook` and use that endpoint's signing secret instead.
4. To try hosted Checkout in the sandbox, use Stripe's test card `4242 4242 4242 4242`, any future expiry date and any valid test CVC. See [Stripe webhook testing](https://docs.stripe.com/webhooks#local-listener) and [Stripe test cards](https://docs.stripe.com/testing).
