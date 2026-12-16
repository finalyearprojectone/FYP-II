# Module responsibilities

The repository is one product with fully separate frontend and backend workspaces. Shared navigation, design tokens, API client, validation conventions, and Prisma data contracts stay outside member-owned feature folders.

| Owner | Frontend module | Backend module | Responsibility |
|---|---|---|---|
| Areeba | `frontend/src/modules/ariba/` | `backend/src/modules/ariba/` | Marketplace discovery, categories, technologies, student listings, project files and integration with reporting and messaging. |
| Rabia | `frontend/src/modules/rabia/` | `backend/src/modules/rabia/` | Real-world challenge feed, posts, discussion details, comments/replies, and upvotes. |
| Laiba | `frontend/src/modules/laiba/` | `backend/src/modules/laiba/` | Vercel AI Gateway project recommendations with keyword fallback, optional auctions, and bids. |
| Fatima | `frontend/src/modules/fatima/` | `backend/src/modules/fatima/` | Registration/login, profiles, roles, account-based messaging, reports, and administration. |

Frontend member folders own their `pages/`, `components/`, `services/`, and `types/` contracts. Backend member folders own `controllers/`, `services/`, `routes/`, `models/`, and `validators/`; route modules are mounted by `backend/src/app.ts`. Shared code belongs in `frontend/src/{components,context,hooks,lib}` and `backend/src/{config,database,middleware,shared}`. All four modules compose into one app, not separate deployments.

## API ownership

- Areeba: `/api/projects`, `/api/categories/projects`.
- Rabia: `/api/challenges`, `/api/categories/challenges`.
- Laiba: `/api/recommendations`, `/api/auctions`.
- Fatima: `/api/auth`, `/api/users`, `/api/conversations`, `/api/reports`, `/api/admin`.

All write routes validate input and enforce identity/ownership server-side. Admin actions require the administrator role. The centralized Prisma schema is the cross-module data contract; do not create duplicate user or category models.
