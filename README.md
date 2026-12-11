# ootd

**Give your AI agent your closet.** Photograph each piece once. Every morning your agent sends you this:

```
☀️ 24°C, clear · Office day
Thursday:
 • Navy oxford shirt   (last worn 23 days ago)
 • Grey chinos
 • Brown belt + brown loafers   (5 weeks unworn)
Why: navy + grey is a clean office base; the loafers are overdue.
Reply ✅ wore it · 🔄 another · or tell me what changed
```

You reply ✅ and it's logged. It counts wears toward laundry, learns which combos you like and which pairings you don't, and once a week tells you what you've ignored for 60 days.

Works with Grok Bot, Claude Code, Codex, or any agent that can run a terminal command. No AI keys. Free.

## The problem

You own a closet full of clothes and wear the same ten pieces. The old rule of thumb holds: you wear 20% of your closet 80% of the time. Not because the rest is bad, but because at 7am, deciding is tiring and the default always wins.

## How it works

```
         "outfit?"              ootd today
  you   ─────────────▶  agent  ─────────────▶  ootd CLI  ──▶ Postgres    items, wear log, likes
 (chat) ◀─────────────  taste  ◀─────────────   facts    ──▶ photos      local folder or private Blob
        morning message             JSON                 ──▶ Open-Meteo  the day's forecast
```

Language models are great at taste and bad at bookkeeping. So `ootd` splits the job down the middle:

| The `ootd` CLI owns the facts | Your agent owns the taste |
|---|---|
| What you own, what's clean, what you wore and when | Labeling a photo: "navy oxford shirt, formality 3, warmth 2" |
| The weather, today's occasion, the formality and warmth that fit | Which of the candidates go together |
| What's overdue, what you wore recently, liked and rejected pairs | The one-line "why" |
| Refuses to log an item that doesn't exist | Understanding "not those shoes" or "client dinner tonight" |

Every morning `ootd today` hands the agent a ranked shortlist per slot (tops, bottoms, shoes...) of pieces that are clean, fit the weather and the occasion, and haven't been worn lately. The agent only picks among those ids, and `ootd wore` refuses ids that don't exist or were retired. Your rotation comes from the wear log, not the model's memory, and the agent won't hand you a shirt you gave away last year.

The CLI makes no AI calls at all. Bring whatever agent you already use.

## Quickstart (local mode, 60 seconds)

Needs Node 22.18 or newer. No accounts, no keys: data lives in `~/.ootd` (an embedded Postgres via PGlite, plus a photos folder).

```sh
npm i -g ootd
ootd init --city "Lisbon" --sample   # your city; --sample adds ~20 example items
ootd today --pretty
```

`today` prints the plan your agent reads: today's weather and occasion, and a ranked shortlist for each slot. The agent turns that into the morning message.

**Hook up your agent:**

- **Grok Bot:** follow [docs/setup-grok.md](docs/setup-grok.md).
- **Claude Code:** the skill ships in the package. Copy it into your skills folder, then ask "what should I wear today?"
  ```sh
  cp -r "$(npm root -g)/ootd/skills/ootd" ~/.claude/skills/
  ```
- **Codex and other agents that load Agent Skills:** copy the same `skills/ootd` folder into that agent's skills folder.
- **Anything else with a terminal:** paste [skills/ootd/SKILL.md](skills/ootd/SKILL.md) into its instructions.

**Ready for your real closet?** The sample items are only for trying it out. Remove them with `ootd delete <ids>` (use `ootd list` to see them), or, in local mode, just delete `~/.ootd` and run `ootd init --city "<your city>"` again without `--sample`. Then send your agent photos of your clothes.

## Features

- **Photo to closet.** Send a photo, the agent labels each piece (category, colors, pattern, formality, warmth). You only correct mistakes.
- **Weather-aware.** Uses the forecast for your city (Open-Meteo, no key) and adds outerwear when it's cold or rainy.
- **Occasion-aware.** A weekly routine (say, office Monday to Friday) plus whatever you tell it that morning.
- **Real rotation.** Candidates are ranked by how long since you wore them, and full outfits aren't repeated within a set window.
- **Laundry counting.** Every wear counts. A shirt drops out after one wear, jeans after five, shoes never, until you say "did laundry". All defaults are editable.
- **Learns.** ❤️ saves a combo. "These don't go together" avoids that pair from then on.
- **Weekly closet report.** Unworn for 60+ days, never worn, most worn, waiting for the wash.
- **Agent-first CLI.** Every command prints one JSON value. Add `--pretty` to read it yourself.
- **Local or cloud.** Zero setup on your machine, or free Neon Postgres and Vercel Blob when your agent runs elsewhere.

## Commands

| Command | What it does |
|---|---|
| `ootd init` | Create the database, save default settings, set your city |
| `ootd add` · `ootd edit` | Add a piece (with its photo) or fix one |
| `ootd list` · `ootd find` · `ootd show` · `ootd photo` | Browse, search by words, see one piece, get its photo |
| `ootd today` | Everything the agent needs to pick today's outfit |
| `ootd wore` · `ootd undo` | Log what you wore, or take it back |
| `ootd reject` · `ootd like` | "Not this today", "these don't go together", "love this" |
| `ootd laundry-done` | Reset wash counts, for everything or a partial load |
| `ootd retire` | Gave it away or it broke. It stays in the history |
| `ootd delete` | Remove pieces that were never worn: mistakes, duplicates, sample items |
| `ootd history` · `ootd report` | What you wore lately, and the closet report |
| `ootd settings` | City, weekly routine, occasions, wash defaults and more |

Every flag and every JSON shape is in [docs/CLI.md](docs/CLI.md).

## Cloud mode

If your agent lives on someone else's computer (Grok Bot does), keep your data somewhere you own: a free Neon Postgres database and a private Vercel Blob store for photos. Set two environment variables and the same commands use them. This is also what lets a web app read the same closet later. See [docs/setup-cloud.md](docs/setup-cloud.md).

## Privacy

- Your data lives in your own database: a folder on your machine, or your own Neon and Blob accounts. There is no ootd server, no account and no telemetry.
- Photos are downscaled and stripped of metadata (including location) before they're stored. In cloud mode the Blob store is private.
- The CLI talks to nothing except Open-Meteo (to find your city and get its forecast) and your own storage.
- Your agent does see your photos and messages, because it labels and styles them. That part is between you and your agent's provider.

## FAQ

**Is it only for office shirts and chinos?**
No. Categories are generic (top, bottom, one-piece, outerwear, shoes, accessory), so dresses, skirts, jumpsuits, heels, scarves and ties all fit. Occasions and their formality ranges are yours to define. The example is just one person's Thursday.

**Do I need Grok?**
No. Grok Bot is the headline setup because you chat with it from your phone and, where scheduling works, it messages you first. Any agent that can run a terminal command works: Claude Code, Codex and others.

**Does it need an OpenAI or xAI API key?**
No. The CLI does no AI itself. Your agent brings the brain.

**What does it cost?**
Nothing. Local mode needs no accounts. Cloud mode fits in the free plans of Neon and Vercel.

**What if I wore something else?**
Tell your agent ("I wore the grey hoodie and jeans"). It finds those pieces and logs what you actually wore.

**How long does adding my closet take?**
Lay out 5 to 10 pieces, take one photo, send it. A few batches and you're done.

## Roadmap

- A web app on Vercel (closet grid, wear stats) on the same database and photos.
- Calendar-aware occasions, so a client meeting means a sharper outfit without you saying so.
- An MCP server, so agents can call `ootd` as tools instead of shell commands.

## Contributing

Issues and pull requests are welcome. Run `npm test` before opening a PR, and keep [docs/CLI.md](docs/CLI.md) in sync with any change to commands or JSON output.

## License

[MIT](LICENSE)
