# BusLogger — web

The web version of the BusLogger app. It has the app's features first — Overview, Rides (collections,
search, filters, sort/range, bus details, edit/delete, import/export JSON, merge), Stats, and Settings
(cloud sync, conflict resolution, version history, default collection, custom lines and models) — plus a
public Community section with leaderboards, the latest public rides and spotter profiles.

Like the app it is offline-first: rides are stored in the browser (signed out or signed in) and synced to
the same PocketBase server through the same `/api/findmybus/sync` protocol. Rides logged before signing
in are merged into the account, exactly like on the phone.

## Run locally

1. Copy `.env.example` to `.env.local` and set `POCKETBASE_URL` to the Find My Bus PocketBase server.
2. `pnpm install`
3. `pnpm dev`

For production, run `pnpm build` and then `pnpm start` behind your reverse proxy. The browser only talks
to `/api/pocketbase/*`, which forwards an allowlist of BusLogger endpoints to `POCKETBASE_URL`.

## PocketBase extension

Copy `pocketbase/pb_hooks/findmybus_web.pb.js`, `pocketbase/pb_hooks/lib/findmybus_web.js` and
`pocketbase/pb_migrations/` into the PocketBase deployment next to the app's hooks
(`FindMyBusApp/pocketbase`), then restart PocketBase. It adds opt-in public profile fields, the public
statistics endpoints and `web` as a device platform. Emails, collection names and devices are never
returned publicly.

## Checks

- `pnpm test`
- `pnpm lint`
- `pnpm build`
