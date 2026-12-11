# The web app

`web/` is a Next.js app for your phone and desktop: today's outfit with one-tap logging, your
closet as a photo grid, the scan flow that measures each piece's colors, laundry, insights
and settings. It reads and writes the **same data as the CLI**, so Grok (or any agent) and
the web app always agree on what you own and what you wore.

## Run it on your computer

From the repo root:

```sh
npm install
OOTD_HOME=~/.ootd npm run dev -w web
```

Open http://localhost:3000. The dev server listens on this computer only, and with no
`OOTD_PASSCODE` set it opens without a login (with a small notice). Anything other than
`next dev` refuses to run without a passcode.

To try it from your phone on the same Wi-Fi, set a passcode first (at least 12 characters),
then let the dev server listen on your network:

```sh
OOTD_PASSCODE='four random words here' npm run dev -w web -- -H 0.0.0.0
```

The local database serves one process at a time. While the dev server runs it holds the
database, so CLI commands against the same `OOTD_HOME` wait and then fail. Stop the server
to use the CLI, or use cloud mode, where both can run together.

The camera works on `localhost` and on HTTPS. On a phone over your local network (plain
HTTP) the browser blocks the camera; **Upload photo** still works.

## Deploy it on Vercel (free)

Vercel's file system is thrown away between requests, so the deployed app always uses cloud
mode: Neon for the database and a private Blob store for photos. It refuses to start
without them, rather than silently losing your closet.

1. **Put the repo on GitHub** (your fork or your own copy).
2. **Import it in Vercel** (New Project → your repo), and set **Root Directory** to `web`.
   Vercel detects Next.js and installs the workspace from the repo root.
3. **Add storage** in the project's **Storage** tab. If you followed
   [setup-cloud.md](setup-cloud.md), connect the same database and store to this project.
   - **Neon** (Marketplace, free plan) adds `DATABASE_URL`.
   - **Blob** with **private** access adds `BLOB_READ_WRITE_TOKEN`.
4. **Set a passcode**: in Settings → Environment Variables, add `OOTD_PASSCODE`, at least 12
   characters (a few unrelated words work well). Every device signs in with it once for 30 days.
   After 20 wrong tries in 10 minutes, logins pause for 10 minutes. Changing the passcode signs
   every device out.
5. **Set your city** on first visit (Settings). A deployed server's clock is UTC, so the app
   uses your city's timezone to know when your day starts, and won't log an outfit until it has one.
6. **Deploy**, open the URL, enter the passcode, then add it to your home screen (it's
   installable as an app).

The first request creates the tables if they don't exist yet; it's safe on a database the
CLI already uses.

### Use the same closet from Grok

Copy the two values into `~/.ootd/.env` on the machine that runs your agent, under the CLI's
namespaced names:

```sh
OOTD_DATABASE_URL=postgres://...         # the project's DATABASE_URL
OOTD_BLOB_READ_WRITE_TOKEN=vercel_blob_rw_...   # the project's BLOB_READ_WRITE_TOKEN
```

See [setup-grok.md](setup-grok.md).

## Environment variables

| Variable | Needed | What it does |
|---|---|---|
| `OOTD_PASSCODE` | Outside `next dev` | The login passcode, 12+ characters. Without it (or if it's shorter), the app shows a setup page instead of your closet. |
| `OOTD_DATABASE_URL` | For cloud mode | Neon Postgres. On Vercel, the integration's `DATABASE_URL` is used too. Locally a generic `DATABASE_URL` is ignored, so another project's database is never touched. Unset: PGlite in `OOTD_HOME`. |
| `OOTD_BLOB_READ_WRITE_TOKEN` | For cloud mode | The private photo store. On Vercel, `BLOB_READ_WRITE_TOKEN` is used too. Unset: photos in `OOTD_HOME`. |
| `OOTD_HOME` | Local only | Where local mode keeps its database and photos (default `~/.ootd`). Its `.env` is loaded, exactly as by the CLI. |

## Privacy

- Photos are private: they're served only through an authenticated route, never from a
  public URL, and they're stored downscaled with all metadata (GPS included) removed.
- Color measurement runs in your browser; only the finished photo and its measured palette
  are uploaded.
- The only outside service the app calls is Open-Meteo, for the forecast at your city's
  coordinates.
- "Lock this device" signs out the device you're on. To sign out every device (say, a lost
  phone), change `OOTD_PASSCODE`.
