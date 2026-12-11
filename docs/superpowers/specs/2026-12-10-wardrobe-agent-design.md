# ootd — Wardrobe Agent — Design

Date: 2026-12-10 · Status: approved to build (owner said "go")

## Open source (added after the owner's go-ahead)

The owner wants this as a free public repo that could catch on. That
adds four decisions:

- **Name:** `ootd` ("outfit of the day"), the CLI is `ootd`. The npm name
  `ootd` was free on 2026-12-10.
- **Zero-setup local mode.** With no `DATABASE_URL`, the data lives in
  PGlite, an embedded Postgres in WASM stored under `~/.ootd/`. Photos
  live in a folder there too. It uses the same SQL as Neon, so there's
  one schema, one dialect and two drivers. Anyone can try it in a
  minute, and the tests run offline. With `DATABASE_URL` set it uses
  Neon, and with `BLOB_READ_WRITE_TOKEN` set photos go to Vercel Blob.
  The owner runs cloud mode.
- **Works with any agent that has a terminal.** Grok Bot is the primary,
  documented setup, but the instructions ship as an Agent Skill
  (`skills/ootd/SKILL.md`), which Claude Code, Codex and others load
  directly and which can also be pasted into Grok Bot.
- **A README written to be shared:** the morning message up top, a
  quickstart that works in 60 seconds, MIT license.

## Intent

The owner wants to stop thinking about what to wear. A Grok Bot agent
knows the whole wardrobe and proposes a complete, well-combined outfit
each day. It also keeps exact track of what was worn, so neglected
clothes get worn and favorites don't get worn out.

Success means getting dressed takes one glance and one reply. After a
few months, the wear log shows the whole closet in rotation instead of
the same ten pieces.

## Goals

- Catalog every item once from a photo. Grok labels it and the owner
  only corrects mistakes.
- Propose a full outfit each day that suits the weather, the day's
  occasion, what's clean and what hasn't been worn lately. Explain the
  choice in one line.
- Logging what was worn takes one reply (✅).
- Track laundry automatically: each item counts its wears since its last
  wash and drops out when it hits its limit, until the owner says
  "laundry done".
- Learn from feedback: save liked combinations and avoid rejected
  pairings.
- Send a weekly note listing pieces unworn for 60+ days.
- Keep all data outside Grok Bot, so a web app on Vercel can be added
  later on the same database and photo store without migrating anything.

## Non-goals (v1)

- A web UI. A Vercel app (closet grid, stats) comes later on the same
  data; v1 does not build it.
- Shopping advice, virtual try-on, other users, sharing.
- Calendar integration. The occasion comes from a weekly routine plus
  whatever the owner says that morning.

## Anti-goals: a failure even if it technically works

- Logging or adding clothes feels like a chore, so the owner stops and
  the rotation data goes blind.
- The bot proposes an item that doesn't exist, is dirty, or is retired.
- The rotation is decided by the model's guesswork instead of the log.
- The data is locked inside Grok Bot's computer.
- It costs money. Free tiers only.

## Constraints

- **Brain:** Grok Bot (xAI agent beta since Aug 2026, on SuperGrok
  Heavy). It has a persistent cloud computer with a filesystem, browser
  and terminal, and the owner chats with it in the Grok app (phone or
  desktop). Grok does all the vision and styling work. **The repo makes
  no LLM API calls and needs no AI keys.**
- **Data:** Neon Postgres (free plan: 1 GB per project, no card, never
  billed), provisioned through the Vercel Marketplace on a Vercel Hobby
  project. The owner's Supabase free-project slots are full, which is
  why Supabase isn't used.
- **Photos:** a private Vercel Blob store on Hobby (free: 1 GB storage,
  10,000 simple operations a month; going over suspends the store rather
  than billing). Photos are downscaled before upload (longest side about
  1024 px, JPEG), which keeps 150 items in roughly 30–50 MB.
- **Weather:** Open-Meteo (free, no key).
- **Language:** TypeScript on Node, so the same core code can run in a
  Next.js app on Vercel later.
- **Unverified on the owner's Grok Bot account**, so step one of the
  build is a smoke test:
  1. Node can be installed and run on Grok's computer.
  2. Grok's computer can reach Neon and Vercel Blob over HTTPS.
  3. A photo sent in the Grok app lands as a file Grok can pass to a
     command.
  4. Grok Bot can run on a schedule or message first (for the 7am
     outfit and the weekly note). If not, the owner asks "outfit?" each
     morning and everything else still works.

## Approaches considered

1. **Everything on Grok's computer** (a local SQLite file plus a photos
   folder). Fastest, with no accounts. Rejected: the data would live
   inside a beta product, and the later Vercel app would need a
   migration.
2. **Cloud database from day one, with the CLI running on Grok's
   computer.** Chosen. It's barely more work than 1, the data belongs to
   the owner, and Vercel later is purely an addition.
3. **Full Vercel web app now, with Grok calling its API.** Rejected for
   v1: it's the most to build before the first outfit, and the owner
   wants Vercel "later, maybe".

Database: Supabase (no free slots left) → **Neon (chosen; it's Postgres,
which the owner already knows, and Vercel's own pick)**. Turso was the
alternative (SQLite, 100 databases and 5 GB free), but it's joining
Supabase, so its free plan may change.

## How it works

```
Owner ──chat (Grok app)──> Grok Bot ──runs──> `ootd` CLI ──> Neon (items, wear log, feedback, settings)
                                                     └──────────> Vercel Blob (private photos)
                                                     └──────────> Open-Meteo (forecast)
later: Vercel web app on the same Vercel project, reading the same Neon + Blob
```

The division of labor is strict. **The CLI owns facts and rules:** what
exists, what's clean, the weather, the occasion, what's overdue, what was
worn recently, and which pairs were liked or rejected. **Grok owns
judgment:** labeling photos and picking the combination from candidates
the CLI hands it. Grok may only use item IDs the CLI returned. The CLI
rejects unknown, dirty or retired IDs when logging.

All CLI output is JSON (for Grok), with an optional human-readable mode.

### Adding clothes

1. The owner sends a photo, or several.
2. Grok looks at each photo and builds the label, then runs
   `ootd add --photo <file> --data '<json>'`.
3. The CLI downscales the photo, uploads it to Blob, inserts the item
   and returns it.
4. Grok confirms in one line ("Added: navy oxford shirt, formal 3,
   warmth 2"). The owner corrects with `edit` only if needed.

Label fields:

| Field | Values |
|---|---|
| `name` | Short and human, e.g. "navy oxford shirt" |
| `category` | `top`, `bottom`, `one_piece`, `outerwear`, `shoes`, `accessory` |
| `subcategory` | Free text, e.g. t-shirt, chinos, loafers, belt |
| `colors` | Main color first |
| `pattern` | `solid`, `stripe`, `check`, `print`, `texture`, `other` |
| `formality` | 1 (gym or lounge) to 5 (suit) |
| `warmth` | 1 (very light) to 5 (heavy coat) |
| `seasons` | Subset of spring, summer, fall, winter |
| `wears_before_wash` | Defaults by subcategory (below) |
| `notes` | Optional |

### Daily outfit

1. At 7am (scheduled, if supported) or when the owner asks, Grok runs
   `ootd today [--occasion <x>]`.
2. The CLI does the following:
   - Fetches today's forecast for the configured city (high and low,
     rain chance).
   - Resolves the occasion: the `--occasion` flag if given, otherwise
     the weekly routine in settings (e.g. Mon–Fri `office`, Sat
     `casual`, Sun `relaxed`).
   - Filters items to those that are active, under their wash limit,
     suit the season, and fit the temperature band and occasion
     formality range.
   - Scores each candidate by neglect (days since last worn, and wear
     count over the last 60 days), and excludes yesterday's items.
   - Returns JSON with:
     - the weather and the occasion
     - candidates grouped by slot (top, bottom, one_piece, outerwear if
       it's cold or rainy, shoes, accessories), ranked by score
     - the full outfits worn in the last 21 days (don't repeat them)
     - liked combinations and rejected pairs
3. Grok picks one outfit and replies in a fixed format:

   ```
   ☀️ 24°C, clear · Office day
   Thursday:
    • Navy oxford shirt   (last worn 23 days ago)
    • Grey chinos
    • Brown belt + brown loafers   (5 weeks unworn)
   Why: navy + grey is a clean office base; the loafers are overdue.
   Reply ✅ wore it · 🔄 another · or tell me what changed
   ```

   Styling rules in the instructions: colors that go together, at most
   one bold pattern, formality matched within ±1 across pieces, and
   shoes and belt matched where it applies.
4. Grok then acts on the reply:
   - ✅ → `ootd wore <ids> --occasion <x>`. This logs the outfit,
     increments each item's `wears_since_wash` and stamps
     `last_worn_at`.
   - 🔄 → Grok picks again from the same candidates. If the owner says
     why ("not that shirt"), Grok runs `ootd reject <ids>` to record
     the rejected pairing or item for that day.
   - A free-text change ("site visit", "it's raining") → rerun `today`
     with the new occasion, or pass the override.
   - The owner wore something else → `ootd wore <ids>` with what
     they actually wore (Grok matches it by name using `ootd find
     <text>`).
   - ❤️ on an outfit → `ootd like <outfit-id>` saves the combination.

### Laundry

- `wears_since_wash` goes up on every logged wear. Once it reaches
  `wears_before_wash`, the item is hidden from candidates.
- `ootd laundry-done` resets every item. `ootd laundry-done
  <ids>` resets only those.
- Default wears before washing, editable in settings:

  | Item | Wears |
  |---|---|
  | underwear-type and gym items | 1 |
  | t-shirts and shirts | 1 |
  | polos | 2 |
  | chinos and trousers | 3 |
  | jeans | 5 |
  | sweaters | 4 |
  | jackets and coats | 15 |
  | shoes and accessories | never |

### Weekly note

`ootd report` returns items unworn for 60+ days, items never worn,
the most-worn items over 30 days, and what's currently waiting to be
washed. Grok sends it on Sundays if scheduling works, or whenever the
owner asks.

### Commands (v1)

`init` (create schema and settings), `add`, `edit`, `find`, `list`,
`show <id>`, `photo <id>` (temporary link to the photo), `today`, `wore`,
`reject`, `like`, `laundry-done`, `retire <id>` (given away or broken;
kept in history), `report`, `settings get|set`.

## Data model (Postgres)

- `items`: id, name, category, subcategory, colors (text[]), pattern,
  formality, warmth, seasons (text[]), wears_before_wash (null = never),
  wears_since_wash, last_worn_at, status (`active` | `retired`),
  photo_pathname, notes, created_at
- `outfits`: id, worn_on (date), occasion, weather (jsonb snapshot),
  liked (bool), created_at
- `outfit_items`: outfit_id, item_id
- `rejections`: item_a, item_b (null for a single-item rejection),
  created_at
- `settings`: key/value jsonb (city name and coordinates, timezone,
  weekly routine, wash defaults, occasion → formality range, temperature
  → warmth band table, repeat window in days)

The wear history is `outfits` + `outfit_items`. "Days since last worn"
and "wears in last 60 days" come from there, with `last_worn_at` as a
fast cache.

## Repo contents

- `src/core/`: queries and the rules (filtering, scoring, laundry).
  These are plain functions that don't depend on the CLI, so a Next.js
  app can import them later.
- `src/cli.ts`: thin command parsing over the core.
- `migrations/`: SQL schema.
- `skills/ootd/SKILL.md`: the standing agent instructions (load as a skill, or paste into Grok Bot). It
  covers its role and the strict division of labor, the add flow, the
  morning flow and message format, reply handling, styling rules, the
  weekly note, and "never invent items; only use IDs from `today`".
- `SETUP.md`: step by step:
  1. Vercel project.
  2. `vercel install neon`.
  3. Private Blob store.
  4. `vercel env pull`.
  5. Copy the env vars to Grok's computer.
  6. Install Node there and clone the repo.
  7. `ootd init`.
  8. Smoke test.
  9. Schedule the 7am and Sunday runs if supported.
- Tests for the rules engine: filtering, scoring, laundry counting,
  repeat avoidance.

## Left to the builder

- ORM or plain SQL, the CLI argument library, and the image-resize
  library.
- Exact scoring weights, the temperature → warmth band table, and the
  occasion → formality ranges, as long as they're editable in settings.
- How the CLI authenticates to the private Blob store from outside
  Vercel (a read-write token is the likely route), and how `photo <id>`
  produces a temporary link Grok can show.
- Repo layout details beyond the above.
