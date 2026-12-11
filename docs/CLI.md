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

### `ootd cutouts`
For every piece that has a photo and no cutout yet, tries to lift the garment off a plain background (a sheet, a wall, a floor) and stores a transparent PNG next to the original. Photos with a busy background are left as they are. The web app uses the cutout in the flat lay and falls back to the photo.

→ `{ "made": n, "skipped": n, "unchanged": n }`

### `ootd show <id>`
→ `{ "item": Item, "photo_url": string|null, "recent_wears": DateString[] }` (the last 10)

### `ootd photo <id>`
→ `{ "id": n, "url": string }`

### `ootd today [--date YYYY-MM-DD] [--occasion <o>]`
Plans the whole day. A day is a list of **moments**, such as gym, office and dinner: today's
moments set with `ootd day` if any, otherwise the weekly routine. For each moment you get:

- the candidates that fit it, per slot (`slots`), ranked by how overdue they are;
- `suggestions`: up to three complete, diverse outfits. They're scored on measured color
  harmony, rotation, formality and pattern, plus the owner's learned taste. Each comes with
  short `why` reasons and the `features` it was scored on;
- `worn`: the outfit already logged for that moment today, if any.

How moments behave:

- An `active` moment (gym, run, training) is sportswear only, shoes included, and a full change
  of clothes: it leaves out the core pieces worn (or planned) in every earlier moment, and every
  later moment leaves out what it wore. Shoes and accessories are exempt.
- An `evening` moment (dinner, date, party) is judged on the evening temperature, for warmth
  and season alike.
- A standard moment that follows another standard one has `carry_from` set. Its suggestions
  keep most of the earlier outfit and change at most two pieces, and those kept pieces are
  listed in `carried`.

`--occasion` plans a one-moment day, without saving it.

When the date is today, `today` remembers what it showed for each moment (the latest run wins):
that's what `wore` learns against.

→ `DayPlan` (see `src/types.ts`): `{ date, weekday, weather, occasions, custom, moments: MomentPlan[] }`

### `ootd day [--add <o>] [--remove <o>] [--set a,b,c] [--reset] [--date YYYY-MM-DD]`
Shows or changes today's moments: "dinner tonight" is `--add dinner`. A day holds at most 4
moments and can't hold the same occasion twice. `--add` and `--remove` can be combined.
`--remove` refuses a moment that already has an outfit logged that day: undo it first.
`--reset` goes back to the routine, and so does any change that ends up equal to it
(`custom` is then false, as in `today`).
→ `{ "date", "occasions": string[], "custom": boolean }`

### `ootd wore <id...> [--occasion <o>] [--date YYYY-MM-DD] [--liked]`
Logs what was actually worn for one moment of the day.

- **Which moment:** the one named by `--occasion`. It's required when the day has more than one
  moment (the error lists them); a one-moment day can leave it out. An occasion logged today
  that isn't one of the day's moments is added to the day, so it shows up in `today`.
- **Laundry:** each piece's `wears_since_wash` goes up by one, at most once a day, so the same
  trousers at the office and then at dinner count as one wear.
- **Unknown or retired ids** are an error, and nothing is logged.
- **Dirty items, or a full outfit repeated on an earlier day** within the repeat window, are
  logged anyway (it really happened) and come back as `warnings`.
- **Weather:** it's saved with the outfit when a city is set.
- **Learning:** when the date is today, ootd learns from the choice, against what `today` last
  showed for that moment. Outfits are matched on their core pieces (accessories don't count).
  The outfit beat the suggestions ranked above it, which you were shown and passed over; taking
  the first one is a mild win over the others. If you put the outfit together yourself, it beat
  all of them, at half weight. If `today` didn't show that moment, nothing is learned.

→ `{ "outfit": Outfit, "warnings": string[] }`

### `ootd undo [<outfit-id>]`
Deletes an outfit (the latest by default), reverses its wash counts, and forgets what was
learned from it (the choice and any like).
→ `{ "removed": Outfit }`

### `ootd reject <id> [<other-id>]`
- With one id: "not this item today". It's left out of today's `today` only, and nudges the
  item's learned score down a little.
- With two ids: "these two don't go together". The pair is avoided from now on.

→ `Rejection`

### `ootd like [<outfit-id>]`
Marks an outfit as liked (the latest by default). Liked outfits show up in
`liked_outfits`, and liking one teaches the taste model (once per outfit).
→ `Outfit`

### `ootd feel cold|warm`
"I was cold" or "I was too warm": shifts the personal comfort offset by 1°C, up to ±6°C,
which is applied to the forecast before choosing warmth.
→ `{ "comfort_offset_c": n, "meaning": string }`

### `ootd taste`
What ootd has learned: how many choices it learned from (weighted: taking the first suggestion
counts a quarter per suggestion passed, wearing your own outfit a half), the comfort offset, and up to three
plain statements. It only states something once the evidence is strong, e.g. "You lean
toward tonal outfits".
→ `{ "signals": n, "comfort_offset_c": n, "statements": string[] }`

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
- `settings set city "Lisbon"` looks up the city, so the value can be a plain name.
- Every other key takes JSON, for example:
  `settings set routine '{"mon":"office",...}'` or `settings set repeat_window_days 14`.

→ `Settings`
