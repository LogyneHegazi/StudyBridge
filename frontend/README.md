# Study Bridge frontend

Study Bridge connects university students with peer tutors. The frontend is a React single-page application built with Vite. It uses React Router for navigation, the Study Bridge API for application data, and Socket.IO for session chat.

## Run locally

From `frontend/` with Node.js and npm available:

```sh
npm install
npm run dev
npm run lint
npm run build
npm run preview
```

Use the backend setup in the [root README](../README.md). The current frontend services point to the local backend on port 3000. When running the backend for integration tests, use an isolated test database and disposable accounts. The preview command serves the production build locally. A deployment must serve the frontend entry point for deep links such as `/my-sessions`.

## Routes and layouts

| Route | View | Access |
| --- | --- | --- |
| `/` | Home or authenticated Overview | Public |
| `/login` | Login | Public |
| `/register` | Register | Public |
| `/browse-listings` | Browse Listings | Sign-in required |
| `/tutors/:id` | Tutor Profile | Sign-in required |
| `/create-listing` | Create Listing | Sign-in required |
| `/my-listings` | My Listings | Sign-in required |
| `/incoming-requests` | Incoming Requests | Sign-in required |
| `/my-sessions` | My Sessions | Sign-in required |
| `/profile` | Profile | Sign-in required |
| `/my-reviews` | My Reviews | Sign-in required |
| `/review/:sessionId/:tutorId` | Write Review | Sign-in required |
| `/notifications` | Notifications | Sign-in required |
| `/chat/:sessionRequestId` | Session Chat | Sign-in and conversation access required |

`App.jsx` defines the routes and wraps them in the token-keyed notification provider. `AppLayout` provides the main landmark, skip link, public header, and the authenticated top bar and sidebar. The compact menu starts at 56rem (896px at the default root scale), closes on navigation or Escape, and restores focus to the toggle on Escape. Page-specific styles add layout breakpoints for cards, forms, and the chat composer. The Home heading keeps the exact `<h1 id="project-name">Study Bridge</h1>` markup.

## Design system

`src/styles/tokens.css` defines the palette, system typography, spacing, radii, shadows, control sizes and focus outline. `ui.css` styles shared controls and content states. `layout.css` styles the application shell. `src/index.css` loads the shared layers and supplies the base reset and reduced-motion behavior.

| Token | Value | Use |
| --- | --- | --- |
| `--color-primary` | `#5145A5` | Primary actions and focus |
| `--color-dark-purple` | `#302D50` | Headings and dark brand surfaces |
| `--color-accent` | `#8B7CF6` | Decorative accents |
| `--color-background` | `#F5F6FA` | App canvas |
| `--color-surface` | `#FFFFFF` | Cards, panels and controls |
| `--color-text` | `#202338` | Main text |
| `--color-muted` | `#6B7280` | Secondary text on white |
| `--color-border` | `#E5E7EB` | Surface dividers |

For a new page, start with `PageHeader` and the shell’s content gutter. Use `FormField` for native controls, `PageState` for loading and empty screens, and `Alert` for action feedback. Use `StatusBadge` when a text status needs semantic coloring and `Rating` for read-only ratings. Use `.ui-button` variants, `.ui-card`, `.ui-panel`, and `.ui-actions` for wrapping action groups. Use `Link` for route navigation and buttons for actions. Verify keyboard focus, contrast on the actual background, narrow widths and long content.

Shared listing presentation is in `src/components/listings/`, including `ListingFields` and `AvailabilityFields`. `src/components/booking/` contains the summaries, scheduling and participant details shared by My Sessions and Incoming Requests. Keep validation, mutation payloads and recovery in the existing page or service that owns them.

## Authentication, notifications and chat

- Authentication uses the existing token and user storage. Protected paths use `ProtectedRoute`, and the auth helper handles expired sessions. Avoid mounting private page state outside the authenticated lifecycle.
- `NotificationProvider` is keyed by token. It owns the unread count, polls while visible, refreshes on focus, and aborts obsolete requests. An unknown count is distinct from a confirmed zero. Notifications filters the loaded records and retains the server cursor for pagination.
- Chat retrieves conversation details and history through HTTP. Its page-scoped Socket.IO connection authenticates with the existing token, joins the authorized conversation, deduplicates live events by message ID, handles acknowledgements, and disconnects on navigation or logout. Reconnection joins the room again.
- `package.json` overrides `ws` to version `8.23.1` for the transitive Socket.IO dependency. Keep the override and lockfile resolution together when reviewing dependency changes. Check installed versions with `npm ls socket.io-client engine.io-client ws`.

## Verification and limitations

The review package contains the Phase 7 and final verification reports, with production browser, automated backend, disposable-database and Socket.IO results. Browser checks cover 320–1920px, the navigation breakpoint, short landscape, native 200% zoom and keyboard navigation. Live Google Calendar, screen-reader use and a physical mobile keyboard were not verified.

The existing live audit passes its functional checks and exits 1 in teardown because its allowlist omits `conversations` and `messages`. Backend review eligibility and listing integrity also remain open. The student stale-refresh issue predates the redesign. A definite stale mutation followed by a failed reload can re-enable a stale row, while confirmed and uncertain mutation paths retain their refresh lock. See the review package for the evidence and narrow recommendations.
