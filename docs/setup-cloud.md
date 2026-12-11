# Cloud mode (free)

By default `ootd` keeps everything in `~/.ootd` on the machine it runs on. Cloud mode moves your closet into storage you own:

- **Neon Postgres** for the items, the wear log, feedback and settings.
- **A private Vercel Blob store** for the photos.

Use it when your agent runs on a computer you don't control (like Grok Bot's), when more than one machine should share one closet, or so a web app can read the same data later.

## What it costs

Nothing. Both live in one Vercel Hobby project:

| Service | Free plan |
|---|---|
| Neon Postgres, through the Vercel Marketplace | 1 GB per project, no card, never bills |
| Vercel Blob on Hobby | 1 GB storage, 10,000 simple operations a month; going over suspends the store instead of billing |

Photos are downscaled before upload (longest side 1024 px, JPEG), so a 150-piece closet takes roughly 30 to 50 MB. These are the limits at the time of writing; check Neon's and Vercel's pricing pages if in doubt.

## Setup

Do this on your own computer. You need a free Vercel account and the Vercel CLI.

```sh
npm i -g vercel
vercel login
```

**1. Create a Vercel project.** It only holds your storage and its keys; nothing gets deployed.

```sh
mkdir ootd-cloud && cd ootd-cloud
vercel link        # answer the prompts to create a new project, e.g. "ootd"
```

**2. Add Neon Postgres.** Pick the free plan if asked. This creates the database, connects it to the project and adds `DATABASE_URL` to its environment variables.

```sh
vercel install neon
```

**3. Create a private Blob store** for the photos, connected to the project:

```sh
vercel blob create-store ootd-photos --access private --yes
```

The Vercel CLI evolves; confirm the flags with `vercel blob create-store --help`. If the store didn't get connected, open the project in the Vercel dashboard, go to **Storage**, select `ootd-photos` and connect it to the project. That adds `BLOB_READ_WRITE_TOKEN`.

**4. Pull the keys.**

```sh
vercel env pull .env.local
```

`.env.local` should now contain `DATABASE_URL` and `BLOB_READ_WRITE_TOKEN`, among other variables `ootd` doesn't use. The CLI reads them under namespaced names (`OOTD_DATABASE_URL`, `OOTD_BLOB_READ_WRITE_TOKEN`) so a generic variable from some other project can never redirect your closet; the next step renames them as it copies. (The web app, deployed on this same Vercel project, reads the generic names directly.)

**5. Copy the two keys to the machine that runs your agent**, into `~/.ootd/.env`. If that's this machine:

```sh
mkdir -p ~/.ootd
grep -E '^(DATABASE_URL|BLOB_READ_WRITE_TOKEN)=' .env.local | sed 's/^/OOTD_/' >> ~/.ootd/.env
chmod 600 ~/.ootd/.env
```

If it's another machine (Grok Bot's computer, a server), put those two lines in `~/.ootd/.env` there. See [setup-grok.md](setup-grok.md) for Grok.

**6. Initialize**, on the machine that runs your agent:

```sh
ootd init --city "Lisbon"
```

The reply should show `"db": "neon"` and `"photos": "blob"`. You're in cloud mode.

You can delete `.env.local` from `ootd-cloud` now. Run `vercel env pull` again whenever you need the keys.

## Environment variables

`ootd` reads three variables. A `.env` file in the current directory, or in `$OOTD_HOME`, is loaded automatically, so `~/.ootd/.env` is the usual place for them.

| Variable | When set | When not set |
|---|---|---|
| `OOTD_DATABASE_URL` | Uses that Neon Postgres database | Embedded Postgres (PGlite) in `$OOTD_HOME/db` |
| `OOTD_BLOB_READ_WRITE_TOKEN` | Stores photos in that private Vercel Blob store | Photos in `$OOTD_HOME/photos` |
| `OOTD_HOME` | Uses that folder for local data and `.env` | `~/.ootd` |

The database and the photo store are switched independently. Set both for full cloud mode; a cloud database with local photos would leave the photos stuck on one machine.

## Moving from local to cloud later

There's no migration tool in v1. Setting `OOTD_DATABASE_URL` points `ootd` at a new, empty database: run `ootd init` and add your closet again. Your local data stays untouched in `~/.ootd/db`, just unused while `OOTD_DATABASE_URL` is set. If you think you'll want cloud mode, set it up before you photograph your whole closet.

## Keep the keys safe

`OOTD_DATABASE_URL` and `OOTD_BLOB_READ_WRITE_TOKEN` give full read and write access to your closet and photos.

- Keep them in `~/.ootd/.env` with `chmod 600`. Never commit them; `.env` files belong in `.gitignore`.
- If one leaks: reset the database password from the Neon console (reachable from the database's page under **Storage** in the Vercel dashboard), check the Blob store's settings in the same place for its token, then run `vercel env pull` again and update `~/.ootd/.env`.
