# API Reference

Base path: `/api`. All bodies are JSON. The session is an HTTP-only cookie (`civicshare_token`) set by login/register; API clients may instead send `Authorization: Bearer <token>` (the token is also returned in the login body). Every response carries an `X-Request-Id` header.

- [Conventions](#conventions)
- [Errors](#errors)
- [Auth](#auth)
- [Tools and availability](#tools-and-availability)
- [Reservations](#reservations)
- [Notifications](#notifications)
- [Business rules](#business-rules)

## Conventions

| Item | Value |
|------|-------|
| Dates | `YYYY-MM-DD` strings, inclusive on both ends, in the community time zone (`APP_TIMEZONE`, default `America/Chicago`) |
| Lists | `{ "data": [...], "meta": { total, page, pageSize, totalPages } }` (`pageSize` max 50) |
| Single items | `{ "data": { ... } }` |
| Access | **Public**, **Auth** (any signed-in user), **Admin** |

## Errors

Every error uses one shape (see [ARCHITECTURE.md, section 8](ARCHITECTURE.md#8-error-handling-contract)):

```json
{ "error": { "code": "VALIDATION_FAILED", "message": "Validation failed",
             "details": [{ "field": "startDate", "message": "Start date cannot be in the past" }],
             "requestId": "39f6b61e-3dd1-4a36-80e0-5ccb6f46396c" } }
```

`details` appears only when there is something field-specific to say. Quote the `requestId` when reporting a problem.

| Status | `code` | Meaning |
|--------|--------|---------|
| 400 | `VALIDATION_FAILED` | Invalid input |
| 400 | `BAD_REQUEST` | Malformed JSON |
| 401 | `UNAUTHENTICATED` | Not signed in, or session expired |
| 403 | `FORBIDDEN` | Signed in but not permitted |
| 404 | `NOT_FOUND` | Unknown route, resource, or someone else's private resource |
| 409 | `CONFLICT` | Dates taken, tool in maintenance, illegal state change, limit reached, duplicate email |
| 413 | `PAYLOAD_TOO_LARGE` | Request body too large |
| 429 | `RATE_LIMITED` | Too many requests |
| 500 | `INTERNAL_ERROR` | Unexpected failure (no internals are exposed) |

## Auth

| Method | Path | Access | Description |
|--------|------|--------|-------------|
| GET | `/health` | Public | `{ "status": "ok", "database": "up", "uptime": 6 }` |
| POST | `/auth/register` | Public, rate-limited | `{ name, email, password }` creates a member and signs in. `201` |
| POST | `/auth/login` | Public, rate-limited | `{ email, password }`. Same generic `401` for a wrong password and an unknown email |
| POST | `/auth/logout` | Public | Clears the cookie. `204` |
| GET | `/auth/me` | Auth | `{ user }` |

## Tools and availability

| Method | Path | Access | Description |
|--------|------|--------|-------------|
| GET | `/tools` | Public | Query: `search`, `category`, `condition`, `status`, `minSafety`, `sort` (`name`\|`safety`\|`newest`), `page`, `pageSize` |
| GET | `/tools/:id` | Public | One tool |
| POST | `/tools` | Admin | Create a tool |
| PATCH | `/tools/:id/status` | Admin | `{ status: "available" \| "borrowed" \| "maintenance" }` (`borrowed` is shown as "In use") |
| GET | `/tools/:id/availability` | Public | Calendar data (below) |

**`PATCH /tools/:id/status`**: moving a tool to `maintenance` cancels its future *pending* reservations and notifies each borrower, atomically. Active loans are left alone. The count is in `meta`:

```json
{ "data": { "id": 1, "status": "maintenance", "...": "..." }, "meta": { "cancelledReservations": 1 } }
```

If the status does not actually change, nothing is cancelled and no notifications are sent.

**`GET /tools/:id/availability?from=YYYY-MM-DD&to=YYYY-MM-DD`** (defaults: today to +90 days; range at most 366 days). It never reveals who booked.

```json
{ "data": { "toolId": 1, "toolStatus": "available", "maintenance": false, "today": "2026-12-06",
            "from": "2026-12-06", "to": "2027-01-05",
            "rules": { "maxDays": 14, "maxAdvanceDays": 180 },
            "blockedRanges": [{ "startDate": "2026-12-26", "endDate": "2026-12-27" }] } }
```

An overdue active loan reports its range extended through today, because the tool is still out. The UI uses `today` (not the browser clock) to decide which days are in the past.

## Reservations

| Method | Path | Access | Description |
|--------|------|--------|-------------|
| POST | `/reservations` | Auth, rate-limited | Create a **pending** reservation for the signed-in user |
| GET | `/reservations/mine` | Auth | My reservations with dashboard `phase`, plus `summary` |
| PATCH | `/reservations/:id/cancel` | Auth (owner or admin) | Cancel a **pending** reservation |
| GET | `/reservations` | Admin | All reservations. Query: `status`, `toolId`, `page`, `pageSize` |
| POST | `/reservations/:id/pickup` | Admin | Check out: pending to active; sets the tool to `borrowed` |
| POST | `/reservations/:id/return` | Admin | Check in: active to returned; frees the tool unless another loan is still out |

**Create**

```http
POST /api/reservations
{ "toolId": 1, "startDate": "2026-12-26", "endDate": "2026-12-27", "note": "Fixing the fence" }
```

```json
201 { "data": { "id": 7, "toolId": 1, "userId": 2, "startDate": "2026-12-26", "endDate": "2026-12-27",
                "status": "pending", "note": "Fixing the fence", "cancelReason": null, "phase": "upcoming",
                "daysUntilStart": 20, "daysUntilDue": 21,
                "tool": { "id": 1, "name": "3100 PSI Pressure Washer", "pickupStation": "Maple Street Garage", "...": "..." } } }
```

`userId` and `status` in the request body are ignored: the user comes from the session and the status is always `pending`.

| Failure | Status | Example |
|---------|--------|---------|
| Invalid dates or note | 400 `VALIDATION_FAILED` | `startDate`: "Start date cannot be in the past" |
| Unknown tool | 404 | |
| Tool under maintenance | 409 | "This tool is under maintenance and cannot be reserved right now" |
| Dates overlap another reservation | 409 | `details: [{ field: "startDate", message: "Already reserved 2026-12-26 to 2026-12-27" }]` |
| Too many open reservations | 409 | "You already have 5 open reservations. Return or cancel one first." |

**Dashboard: `GET /reservations/mine`**

```json
{ "summary": { "overdue": 1, "active": 1, "upcoming": 2, "past": 3 }, "today": "2026-12-06",
  "data": [ { "id": 1, "phase": "overdue", "status": "active", "daysOverdue": 3,
              "returnInstructions": "Overdue by 3 days. Please return the tool to Oak Park Community Shed as soon as you can and let an inventory manager know so it can be checked back in.",
              "tool": { "name": "Gas Leaf Blower / Vacuum", "pickupStation": "Oak Park Community Shed" } },
            { "id": 2, "phase": "active", "returnInstructions": "Return by Tue, Dec 8 to Wicker Park Tool Corner, cleaned and with all accessories." } ] }
```

`phase` is derived from the status and today's date (never stored): `upcoming`, `active`, `overdue` (active and past its end date), `past` (returned or cancelled, or ended).

**State rules** (409 when violated): cancel only from `pending`; pickup only from `pending`, only on or after `startDate`, not after `endDate`, and not while the tool is in maintenance; return only from `active`.

Someone else's reservation answers `404`, not `403`, so ids cannot be probed.

## Notifications

| Method | Path | Access | Description |
|--------|------|--------|-------------|
| GET | `/notifications` | Auth | `{ data: [...], meta: { unread } }`, newest first |
| PATCH | `/notifications/:id/read` | Auth (owner) | Mark one read (`404` for other users' ids) |
| POST | `/notifications/read-all` | Auth | `{ data: { updated: n } }` |

Types: `reservation.created`, `reservation.cancelled`, `reservation.returned`.

## Business rules

Defined once in `backend/src/domain/reservationRules.js`:

| Rule | Value |
|------|-------|
| Longest loan | 14 days (inclusive) |
| Furthest booking ahead | 180 days |
| Open reservations per member | 5 (pending + active) |
| Start date | today or later (community time zone) |
| Note | at most 300 characters, HTML stripped |
| Overlap | none allowed on the same tool among pending and active reservations (inclusive of both end days) |
