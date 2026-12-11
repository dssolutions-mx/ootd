# `ootd` CLI reference

Built for agents first. Every command prints **one JSON value to stdout**. On failure it prints
`{"error": "<message>"}` to stdout and exits with code 1. Add `--pretty` to any command for
indented output a human can read.

## Storage modes

| Variable | Set | Not set |
|---|---|---|
| `OOTD_DATABASE_URL` | Neon Postgres (cloud) | PGlite: embedded Postgres in `$OOTD_HOME/db` |
| `OOTD_BLOB_READ_WRITE_TOKEN` | Private Vercel Blob store | Photos in `$OOTD_HOME/photos` |
| `OOTD_HOME` | Data folder | `~/.ootd` |

`$OOTD_HOME/.env` is loaded automatically. A `.env` in the current directory is deliberately ignored, and the variable names are namespaced, so another project's `OOTD_DATABASE_URL` can never redirect your closet.

The local database (PGlite) serves one process at a time: commands wait up to 15 s for each other, then fail with a clear error. Run commands one after another.

## Commands

### `ootd init [--city <name>] [--sample]`
Creates the schema. It's safe to run again: defaults live in code and `init` never overwrites your settings (only `--city`, if given, is saved). `--city` looks up
the coordinates and timezone for the weather. `--sample` adds about 20 example items with no
photos, so you can try `today` right away.
→ `{ "db": "pglite"|"neon", "photos": "local"|"blob", "settings": Settings, "sample_items": n }`

### `ootd add --data '<NewItem json>' [--photo <file>]`
Adds one item. If `wears_before_wash` is missing, it comes from the subcategory, then the
category, in `settings.wash_defaults`. With `--photo`, the garment's colors are measured from
the photo (background removed, white-balanced, named against a fashion palette) and saved as
`palette`; `colors` may then be omitted and is filled from the palette's names.
→ `Item`

### `ootd edit <id> [--data '<partial json>'] [--photo <file>]`
→ `Item`

### `ootd list [--category <c>] [--status active|retired|all] [--dirty]`
Defaults to `--status active`. `--dirty` lists only items at or over their wash limit.
→ `Item[]`

### `ootd find <text>`
Case-insensitive match on name, subcategory, colors and notes. This is how an agent maps
"my grey chinos" to an id.
→ `Item[]`

### `ootd show <id>`
→ `{ "item": Item, "photo_url": string|null, "recent_wears": DateString[] }` (the last 10)

### `ootd photo <id>`
→ `{ "id": n, "url": string }`

### `ootd today [--occasion <o>] [--date YYYY-MM-DD]`
Collects everything needed to dress the owner: the filtered, rotation-ranked candidates per
slot, plus `suggestions`, up to three complete, diverse outfits scored on measured color
harmony, rotation, formality and pattern, each with short `why` reasons. An agent can propose
`suggestions[0]` as is, or build its own from `slots`.
→ `TodayPlan` (see `src/types.ts`)

### `ootd wore <id...> [--occasion <o>] [--date YYYY-MM-DD] [--liked]`
Logs what was actually worn. Each item's `wears_since_wash` goes up by one.
- Unknown or retired ids are an error, and nothing is logged.
- Dirty items, or a full outfit repeated within the repeat window, are logged anyway (it
  really happened) and come back as `warnings`.
- The occasion defaults to the day's routine.
- The weather is saved with the outfit when a city is set.

→ `{ "outfit": Outfit, "warnings": string[] }`

### `ootd undo [<outfit-id>]`
Deletes an outfit (the latest by default) and reverses its wash counts.
→ `{ "removed": Outfit }`

### `ootd reject <id> [<other-id>]`
- With one id: "not this item today". It's left out of today's `today` only.
- With two ids: "these two don't go together". The pair is avoided from now on.

→ `Rejection`

### `ootd like [<outfit-id>]`
Marks an outfit as liked (the latest by default). Liked outfits show up in
`today.liked_outfits`.
→ `Outfit`

### `ootd laundry-done [<id...>]`
Sets `wears_since_wash` back to 0 for the given items, or for every item if no ids are given.
→ `{ "reset": n }`

### `ootd retire <id>`
For an item that was given away or broke. It stays in the history.
→ `Item`

### `ootd delete <id...>`
Permanently removes items that have **never been worn**: one added by mistake, a duplicate, or
the `--sample` items. If any of the ids has been worn, nothing is deleted and the error points
to `retire`, which keeps the history.
→ `{ "deleted": Item[] }`

### `ootd history [--days 30]`
→ `Outfit[]`, newest first

### `ootd report [--days <neglect_window_days>]`
→ `Report`

### `ootd settings` · `ootd settings set <key> <json>`
- `settings set city "Monterrey"` looks up the city, so the value can be a plain name.
- Every other key takes JSON, for example:
  `settings set routine '{"mon":"office",...}'` or `settings set repeat_window_days 14`.

→ `Settings`
