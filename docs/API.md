# Chasing Paces server API

The server is part of this Next.js app: every file under `app/api/` is an endpoint, deployed by Vercel with the website. The website and the [iOS app](https://github.com/AdeoyeM/chasing-paces-ios) both use it.

- [Running it locally](#running-it-locally)
- [Deploying](#deploying)
- [Signing in](#signing-in)
- [Endpoints](#endpoints)
- [Connecting music and Strava](#connecting-music-and-strava)
- [How the code is organised](#how-the-code-is-organised)
- [Known limits](#known-limits)

## Running it locally

```sh
npm install
npm run dev
```

With no `DATABASE_URL` set, the server uses an embedded Postgres ([PGlite](https://pglite.dev)) that stores its data in `.data/`, so there is nothing to install. Delete `.data/` to start with an empty database.

Accounts, goals and run history work straight away. Playlists and Strava answer `503 provider_not_configured` until their credentials are added to `.env.local` (copy `.env.example`).

## Deploying

1. Create a Postgres database. On Vercel: **Storage > Create Database > Neon**, which adds `DATABASE_URL` to the project.
2. Create the tables: put the same `DATABASE_URL` in `.env.local` and run `npm run db:migrate`. It is safe to run again after schema changes.
3. In **Project Settings > Environment Variables** add `SESSION_SECRET` (`openssl rand -base64 32`) and `APP_URL` (`https://chasing-paces.vercel.app`), plus the music and Strava values below when you have them.

| Variable | Needed for |
|---|---|
| `DATABASE_URL` | Everything. Required in production. |
| `SESSION_SECRET` | Linking Strava. Required in production. |
| `APP_URL` | Strava's redirect back to the server. |
| `SPOTIFY_CLIENT_ID`, `SPOTIFY_CLIENT_SECRET` | Spotify playlists |
| `APPLE_MUSIC_TEAM_ID`, `APPLE_MUSIC_KEY_ID`, `APPLE_MUSIC_PRIVATE_KEY` | Apple Music playlists |
| `STRAVA_CLIENT_ID`, `STRAVA_CLIENT_SECRET` | Strava |

## Signing in

`POST /api/auth/register` and `POST /api/auth/login` return a session token and also set it as an `HttpOnly` cookie.

- **Website:** the browser sends the cookie automatically.
- **iOS app:** sends `Authorization: Bearer <token>` and keeps the token in the Keychain.

Sessions last 30 days. Passwords are hashed with scrypt, and only a SHA-256 hash of each session token is stored.

Errors always have this shape, with a matching HTTP status:

```json
{ "error": { "code": "invalid_request", "message": "Password must be between 8 and 200 characters" } }
```

| Status | Code | Meaning |
|---|---|---|
| 400 | `invalid_request` | A field is missing or invalid; the message says which |
| 401 | `unauthorized`, `invalid_credentials` | Not signed in, or wrong email or password |
| 404 | `not_found` | No such run |
| 409 | `email_taken`, `id_taken`, `strava_not_connected` | Conflicts with existing data |
| 502 | `provider_error` | Spotify, Apple Music or Strava could not be reached |
| 503 | `provider_not_configured` | That service's credentials are not set on the server |

## Endpoints

All endpoints except register, login and the Strava callback need a signed-in user.

### Account

| Method and path | Body | Returns |
|---|---|---|
| `POST /api/auth/register` | `email`, `password` (8+ characters), optional `name` | `201` `{ token, user }` |
| `POST /api/auth/login` | `email`, `password` | `{ token, user }` |
| `POST /api/auth/logout` | | `204`; the session stops working |
| `GET /api/me` | | `{ user }` |
| `PATCH /api/me` | Any of `name`, `preferredUnit` (`"km"`, `"mile"`), `musicProvider` (`"spotify"`, `"apple"`, `null`) | `{ user }` |
| `DELETE /api/me` | | `204`; deletes the account and all its data |

```json
{
  "id": "b3eddb5a-38aa-4159-a4ce-adcd9c33704a",
  "email": "runner@example.com",
  "name": "Misty",
  "preferredUnit": "km",
  "musicProvider": "spotify",
  "stravaConnected": false,
  "createdAt": "2026-12-17T18:05:19.025Z"
}
```

### Goal

Each user has one current race goal.

| Method and path | Body | Returns |
|---|---|---|
| `GET /api/goal` | | `{ goal }`, where `goal` is `null` if none is saved |
| `PUT /api/goal` | `distance`, `unit`, `goalSeconds` | `{ goal }` |
| `DELETE /api/goal` | | `204` |

### Run history

| Method and path | Body | Returns |
|---|---|---|
| `GET /api/runs` | | `{ runs }`, newest first, up to 200 |
| `POST /api/runs` | `startedAt` (ISO 8601), `distanceMeters`, `durationSeconds`; optional `id` (UUID), `name`, `goalDistanceMeters`, `goalSeconds` | `201` `{ run }` |
| `DELETE /api/runs/{id}` | | `204` |

The app can choose a run's `id` itself. Posting the same `id` again returns the saved run rather than creating a duplicate, so a retry after a dropped connection is safe.

```json
{
  "id": "afa90713-cc45-4ee0-af3b-fd9a400ce985",
  "startedAt": "2026-12-17T07:00:00.000Z",
  "distanceMeters": 5000,
  "durationSeconds": 1500,
  "name": null,
  "source": "app",
  "goalDistanceMeters": 21100,
  "goalSeconds": 7200
}
```

`source` is `"app"` for runs recorded in Chasing Paces and `"strava"` for imported ones.

### Playlists

`GET /api/music/playlists?bpm=165`

| Query | |
|---|---|
| `bpm` | Required. Whole number from 60 to 220. |
| `provider` | `spotify` or `apple`. Defaults to the profile's `musicProvider`. |
| `storefront` | Apple Music country code, for example `us`. Defaults to `gb`. |

Returns `{ provider, bpm, playlists }`. Each playlist has `id`, `provider`, `name`, `description`, `owner`, `imageUrl` and `url`; opening `url` launches the playlist in the service's app.

Neither Spotify nor Apple Music gives new apps the tempo of individual songs, so the server searches each service for playlists named for the tempo (`"165 bpm running"`).

### Strava

| Method and path | |
|---|---|
| `GET /api/strava/connect` | Returns `{ url }`: the Strava page to send the user to. Add `?client=ios` from the iOS app. |
| `GET /api/strava/callback` | Strava redirects the browser here. Not called by the apps. |
| `POST /api/strava/sync` | Imports recent Strava runs into the run history. Returns `{ imported }`. |
| `DELETE /api/strava` | Unlinks Strava and revokes access. Imported runs are kept. |

How linking works:

```mermaid
sequenceDiagram
    participant App
    participant Server
    participant Strava
    App->>Server: GET /api/strava/connect
    Server-->>App: { url } (includes a signed state naming the user)
    App->>Strava: opens url; the user approves
    Strava->>Server: redirect to /api/strava/callback?code&state
    Server->>Strava: swap code for tokens
    Server-->>App: redirect to /?strava=connected (web) or chasingpaces://strava?status=connected (iOS)
    App->>Server: POST /api/strava/sync
```

`status` is `connected`, `denied` (the user declined, or withheld activity access) or `failed`.

## Connecting music and Strava

**Spotify**

1. Create an app at <https://developer.spotify.com/dashboard>. Any redirect URI will do; it isn't used.
2. Copy the Client ID and Client Secret into `SPOTIFY_CLIENT_ID` and `SPOTIFY_CLIENT_SECRET`.

**Apple Music** (needs a paid Apple Developer membership)

1. In **Certificates, IDs & Profiles > Keys**, create a key with **Media Services (MusicKit)** enabled and download the `.p8` file.
2. Set `APPLE_MUSIC_KEY_ID` (the key's ID), `APPLE_MUSIC_TEAM_ID` (your Team ID) and `APPLE_MUSIC_PRIVATE_KEY` (the file's contents, with line breaks written as `\n`).

**Strava**

1. Create an app at <https://www.strava.com/settings/api>.
2. Set **Authorization Callback Domain** to the server's domain: `chasing-paces.vercel.app` in production, `localhost` for development.
3. Copy the Client ID and Client Secret into `STRAVA_CLIENT_ID` and `STRAVA_CLIENT_SECRET`.

A new Strava app can only be linked by its owner until Strava approves it for more athletes.

## How the code is organised

```
app/api/**/route.ts     One file per endpoint. Each exports GET, POST, ... functions.
lib/server/
  http.ts               Error type, JSON error responses, the route() wrapper
  db.ts                 Database connection (Postgres, or embedded PGlite locally and in tests)
  passwords.ts          Password hashing
  sessions.ts           Session tokens, cookie, requireUser()
  validation.ts         Checks on request bodies
  signing.ts            Tamper-proof values (the Strava state)
  users.ts, runs.ts     Row types and the JSON shapes sent to clients
  music/                Spotify and Apple Music search, playlist ranking
  strava.ts             Strava linking, token refresh, run import
db/schema.sql           Tables. Applied by `npm run db:migrate`.
__tests__/api/          API tests
test-support/api.ts     Test helpers
```

Tests call the route functions directly against an in-memory PGlite database, with Spotify, Apple Music and Strava replaced by canned responses:

```sh
npm test
```

## Known limits

- No rate limiting on sign-in or registration.
- No email verification or password reset.
- Strava tokens are stored unencrypted in the database.
- The website has no sign-in screens yet; accounts are used from the iOS app.
- Spotify, Apple Music and Strava have only been tested against canned responses, not the live services.
