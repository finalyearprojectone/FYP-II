# Foundry architecture

Foundry is a single monorepo with two independently runnable applications. The Next.js App Router frontend lives in `frontend/`; the Express REST API, Prisma schema, and PostgreSQL access live in `backend/`. The frontend uses a same-origin Next.js proxy for API requests so the browser never needs a separate API origin or permissive cross-origin credentials policy.

## Feature ownership

- Areeba owns project discovery, student listings, categories, technologies and access to project images and documents.
- Rabia owns community challenge posts, comments/replies, and votes.
- Laiba owns recommendation ranking and optional interest-only auctions.
- Fatima owns identity, profiles, conversations, reports, and moderation.

`backend/src/app.ts` composes member-owned routers and shared error handling. `backend/src/database/seed-categories.ts` idempotently seeds only built-in category taxonomy. `frontend/src/lib/api.ts` is the shared typed API client.

## Runtime configuration

The browser talks to `/api/proxy/*`, handled by `frontend/src/app/api/proxy/[...path]/route.ts`. That route enforces same-origin writes and forwards the HttpOnly cookie to the Express service. `API_INTERNAL_URL` selects the private upstream URL; local development defaults to `http://127.0.0.1:4000`. `DATABASE_URL` and `BETTER_AUTH_SECRET` are server-only. `GROQ_API_KEY` enables AI recommendations through Groq and `FOUNDRY_AI_MODEL` can select a Groq model (default `openai/gpt-oss-20b`); when generation fails, recommendations use a transparent lexical fallback.

## Data and safety

Prisma schema changes must be reviewed and applied to the connected PostgreSQL database before serving new API code. Every private query is scoped to the authenticated user or an administrator. Content moderation changes project visibility; messages are visible only to conversation members. Auctions store bids as non-financial interest signals and have no payment or settlement integrations.
