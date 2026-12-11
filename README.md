# ootd

**Your closet, styled every morning.** Scan each piece once. `ootd` measures its true colors,
then proposes a complete outfit every day that fits the weather, the occasion, what's clean, and
what you haven't worn in a while. Use it from the web app on your phone, or let your AI agent
(Grok Bot, Claude Code, Codex…) send it to you.

<p align="center">
  <img src="docs/images/today.jpg" width="24%" alt="Today: the weather, the occasion and a complete outfit with measured color chips">
  <img src="docs/images/scan.jpg" width="24%" alt="Scan: a garment photo with its measured palette, white-balance badge and color tools">
  <img src="docs/images/closet.jpg" width="24%" alt="Closet: a photo grid with search and color filters">
  <img src="docs/images/insights.jpg" width="24%" alt="Insights: rotation, the wear calendar and the closet's color wheel">
</p>

Or, from your agent:

```
☀️ 15°C, clear · Office day
Thursday:
 • Navy oxford shirt   (never worn)
 • Grey chinos
 • Camel overcoat
 • Brown belt + brown loafers   (5 weeks unworn)
Why: navy + grey is a classic neutral base; the loafers are overdue.
Reply ✅ wore it · 🔄 another · or tell me what changed
```

Free, self-hosted, no AI keys. MIT.

## The problem

You own a closet full of clothes and wear the same ten pieces. You wear 20% of your closet 80% of
the time, not because the rest is bad, but because at 7am deciding is tiring and the default always
wins. `ootd` makes the decision for you, and keeps the whole closet in rotation.

## How it works

```
  phone ──▶ web app ─┐
                     ├──▶  ootd core  ──▶  Postgres   items, palettes, wear log, likes
  "outfit?" ─▶ agent ┘     facts + taste ──▶ photos     private, metadata stripped
                                         ──▶ Open-Meteo the day's forecast
```

**Colors are measured, not guessed.** When you scan a piece, `ootd`:

1. finds the background from the photo's border (the bed, the floor) and removes it, and also
   removes the shadow the garment casts on it,
2. white-balances against that background when it's a light neutral, or against a spot you tap
   (warm bedroom light doesn't turn navy into purple),
3. clusters the garment's pixels in a perceptual color space (OKLab), folds fabric folds,
   highlights and blurred stripe edges back into the colors they belong to, and keeps the
   real ones with their share,
4. names each against a curated fashion palette (navy, camel, olive, burgundy, denim… 63 names),
   and stores the exact value too.

On a test photo with folds, uneven light and noise, navy comes back as `#1f2a45` against a true
`#1f2a44`; a navy-and-white striped shirt on a white sheet comes back as navy and white, not navy
and "background". If a photo fools it, the scan screen has a **calibrate** tap and an **eyedropper**
with a magnifier loupe.

**Outfits are scored, not vibes.** Every morning the core filters what's clean and fits the weather,
the season and the occasion's formality, ranks pieces by how overdue they are, then scores complete
outfits on:

| | |
|---|---|
| **Color harmony** | Neutrals anchor; one or two accents; analogous or complementary; no clashes; tonal outfits need contrast |
| **Rotation** | Never-worn and long-unworn pieces come first; nothing from yesterday; no repeat of a recent outfit |
| **Formality** | Pieces agree with each other and with the occasion |
| **Pattern** | Prefers at most one bold pattern (a preference, not a hard rule) |
| **Your taste** | A learned bonus from your past choices, capped so it reorders close calls. It never overrides cleanliness, weather, formality or avoided pairs |

You get the top three, each with a one-line *why*. The web app shows them directly. An agent
starts from them, and can deviate when you tell it something ("client dinner tonight", "not
those shoes").

**Facts stay facts.** Language models are great at taste and bad at bookkeeping, so the agent
never decides what's clean, what you wore or what exists. `ootd wore` refuses items that don't
exist or were given away, laundry is counted, and the rotation comes from the wear log, not from
a model's memory.

## Quickstart

### The CLI and your agent (60 seconds)

Needs Node 22.18+. No accounts: data lives in `~/.ootd` (an embedded Postgres via PGlite, plus a
photos folder).

```sh
git clone https://github.com/dssolutions-mx/ootd.git && cd ootd
npm install && npm run build
npm link                             # puts the `ootd` command on your PATH
ootd init --city "Lisbon" --sample   # your city; --sample adds ~20 example pieces
ootd today --pretty
```

(`ootd` isn't on npm yet. Once it is, `npm i -g ootd` replaces the first three lines.)

Then hook up your agent:

- **Grok Bot:** [docs/setup-grok.md](docs/setup-grok.md).
- **Claude Code:** the skill is in the repo. Copy it in, then ask "what should I wear today?"
  ```sh
  cp -r skills/ootd ~/.claude/skills/
  ```
- **Codex and other agents that load Agent Skills:** copy the same `skills/ootd` folder.
- **Anything else with a terminal:** paste [skills/ootd/SKILL.md](skills/ootd/SKILL.md) into its
  instructions.

### The web app

```sh
git clone https://github.com/dssolutions-mx/ootd.git && cd ootd
npm install
node src/cli.ts init --city "Lisbon" --sample
npm run dev -w web            # http://localhost:3000
```

To use it from your phone every day, deploy it on Vercel's free plan with a free Neon database
and a private Blob store for photos: [docs/setup-web.md](docs/setup-web.md). The CLI, your agent
and the web app then share the same closet.

**Ready for your real closet?** Remove the sample pieces with `ootd delete <ids>` (see `ootd list`),
or in local mode delete `~/.ootd` and run `ootd init --city "<your city>"` again. Then scan your
clothes: lay out a piece on a plain, light surface, fill the frame, daylight if you can.

## Features

- **Scan to closet.** Live camera with a framing guide (or any photo), measured palette, one-tap
  white balance, eyedropper with loupe, and labeling (category, pattern, formality, warmth,
  seasons) with batch "scan next".
- **Today.** Weather sentence, the outfit head to toe with color chips, *why it works*, **Wore it**
  with undo, **Another**, **Not this piece**, ❤️, and a one-tap occasion switch.
- **Weather- and season-aware.** The forecast for your city (Open-Meteo, no key) sets the warmth
  range and adds outerwear when it's cold or rainy; a 30°C December day counts as summer.
- **Laundry counting.** A shirt drops out after one wear, jeans after five, shoes never, until
  "laundry done". All limits are editable.
- **Whole days, not just mornings.** Training at 7, the office, dinner at 9: each moment gets its
  own outfit. The gym is sportswear only. Dinner starts from what you wore to the office and changes
  at most two pieces. Laundry counts a piece once per day.
- **Learns your taste.** Every choice teaches a small Bayesian preference model, which runs on your
  own data with no model files and no API: what you wear over the suggestions you passed, ❤️, "not
  this piece". It explores neglected pieces with Thompson sampling instead of repeating your
  favorites, learns whether you run cold, and tells you what it learned ("You lean toward tonal
  outfits").
- **Insights.** How much of your closet you actually wear, a 12-week wear calendar, the pieces
  waiting for a turn, the most worn, and your closet's color wheel.
- **Private by default.** Passcode-protected web app, private photo storage, export everything as
  JSON.
- **Agent-first CLI.** Every command prints one JSON value (`--pretty` for humans).

## Commands

| Command | What it does |
|---|---|
| `ootd init` | Create the database, set your city |
| `ootd add` · `ootd edit` | Add a piece (its colors are measured from `--photo`) or fix one |
| `ootd list` · `ootd find` · `ootd show` · `ootd photo` | Browse, search by words, see one piece, get its photo |
| `ootd today` | The day's moments, each with its candidates and three best outfits |
| `ootd day` | Change today's moments: `--add dinner`, `--remove gym`, `--reset` |
| `ootd wore` · `ootd undo` | Log what you wore, or take it back |
| `ootd reject` · `ootd like` | "Not this today", "these don't go together", "love this" |
| `ootd feel` · `ootd taste` | "I was cold" / "too warm", and what ootd has learned about you |
| `ootd laundry-done` | Reset wash counts, for everything or a partial load |
| `ootd retire` · `ootd delete` | Gave it away (kept in history), or remove a never-worn mistake |
| `ootd history` · `ootd report` | What you wore lately, and the closet report |
| `ootd settings` | City, weekly routine, occasions, wash limits and more |

Every flag and JSON shape: [docs/CLI.md](docs/CLI.md).

## Where your data lives

| | Local mode | Cloud mode |
|---|---|---|
| Database | PGlite in `~/.ootd` | Neon Postgres (free plan) |
| Photos | `~/.ootd/photos` | Private Vercel Blob (free plan) |
| Good for | Trying it, an agent on your own machine | Grok Bot, the deployed web app, several devices |

Cloud setup: [docs/setup-cloud.md](docs/setup-cloud.md). The CLI only reads its own namespaced
variables (`OOTD_DATABASE_URL`, `OOTD_BLOB_READ_WRITE_TOKEN`) from `~/.ootd/.env`, so another
project's `DATABASE_URL` can never redirect your closet.

## Privacy

- There's no ootd server, account or telemetry. Your data lives in your own database.
- Photos are downscaled and stripped of metadata (including location) before they're stored, and
  they're only ever served through the passcode-protected app or short-lived signed links.
- Color measurement runs on your device (in the browser, or in the CLI).
- The only outside service is Open-Meteo, for your city's forecast.
- If you use an AI agent, it sees the photos and messages you send it. That's between you and its
  provider.

## FAQ

**Is it only for shirts and chinos?** No. Categories are generic (top, bottom, one-piece,
outerwear, shoes, accessory): dresses, skirts, jumpsuits, heels, scarves all fit. Occasions and
their formality ranges are yours.

**Do I need an AI agent?** No. The web app proposes outfits on its own. An agent adds
conversation: photos in a chat, "client dinner tonight", a 7am message.

**Do I need an API key?** No. `ootd` does no AI itself.

**What does it cost?** Nothing. Local mode needs no accounts; the deployed setup fits in the free
plans of Vercel, Neon and Vercel Blob.

**My phone takes HEIC photos.** The scan screen's camera and "Take photo" usually hand over JPEG.
If a browser can't read an uploaded HEIC file, it says so; export it as JPEG.

## Roadmap

- Calendar-aware occasions (a client meeting means a sharper outfit without you saying so).
- An MCP server, so agents call `ootd` as tools instead of shell commands.
- On-device garment segmentation and auto-labeling (image embeddings in the browser) for busy
  backgrounds.
- A learned "goes well together" score between pieces, from what you wear and like.
- Packing lists for trips, from the forecast at your destination.

## Contributing

Issues and pull requests are welcome. Before a PR: `npm run typecheck && npm test`, and for the
web app `npm run typecheck -w web && npm test -w web`. Keep [docs/CLI.md](docs/CLI.md) in sync
with any change to commands or JSON output.

## License

[MIT](LICENSE)
