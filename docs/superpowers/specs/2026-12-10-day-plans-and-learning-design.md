# Day plans and the learning layer: design

Date: 2026-12-10 · Status: approved ("build both")

## Why

- **Day plans:** real days have several outfits: training at 7, the office, a dinner. One
  outfit per day doesn't fit.
- **Learning:** today ootd's taste is fixed rules. It should learn the owner's taste from what
  they pick, and keep exploring the closet without becoming annoying.

## Day plans

A day is an ordered list of **moments**, each one an occasion name: `["gym", "office", "dinner"]`.

- **The usual day** comes from the routine, which becomes `Record<Weekday, string[]>`. A legacy
  single string still loads, as a one-moment day.
- **Today's day** can differ. `day_plans(date, occasions[])` stores an override, such as
  "dinner tonight". `ootd day --add dinner` and the web app's "add a moment" write it.
- **A moment is keyed by its occasion.** A day can't hold the same occasion twice.
- **Each moment has its own plan** (candidates and suggestions) and its own logged outfit
  (`outfits.occasion`). The web app allows one logged outfit per (date, occasion).
- **Occasion flags** (in settings):
  - `active: true` (gym, run, training): sportswear. Nothing carries into or out of it.
  - `evening: true` (dinner, date, party): the warmth is judged on the evening temperature
    (the mean of the day's low and high), not the afternoon high.
- **Moving from one moment to the next:**
  - Into or out of an active moment, it's a full change. Pieces already worn earlier that day
    aren't offered again, except shoes and accessories.
  - Between two standard moments (office to dinner), the next moment's suggestions start from
    the earlier outfit: **keep most pieces, change at most 2**, e.g. a blazer instead of
    nothing, loafers instead of sneakers. A suggestion that changes nothing ("keep it on") is
    allowed when it already fits. Kept pieces are listed in `Suggestion.carried`.
  - "The earlier outfit" is what was logged for the previous moment if there is one; otherwise
    that moment's top suggestion.
- **Laundry:** a piece worn in two moments on the same day is **one** wear. Undoing one of
  them doesn't uncount the wear if another outfit that day still has the piece.
- **Rotation** counts distinct days, not outfits.

## Learning

All of it is local and free, and it's explainable: no model files, no API.

- **Signals,** recorded in `feedback`:
  - **chosen vs passed:** logging an outfit compares it with the day's suggestions ranked
    above it. Those were shown first and passed over (🔄). If the owner wore something of
    their own, all three suggestions count as passed, at half weight.
  - `liked`, `rejected_item` ("not this piece"), `rejected_pair` ("these don't go together").
  - `too_cold` / `too_warm`, from the worn outfit or `ootd feel cold|warm`.
- **The preference model:** Bayesian pairwise logistic regression (Bradley–Terry), with a
  diagonal Gaussian over each weight, updated online after every signal. It has no training
  runs and no data to ship.
  - **Features** (`OutfitFeatures`): the composer's sub-scores (color, rotation, formality,
    pattern), accent count, tonal, neutral-only, top/bottom contrast, mean formality, bold
    patterns, and color families present.
  - **A per-item bias,** so pieces the owner reaches for rise and pieces they skip sink.
- **Using it:** the composer adds a bonus from the model to every candidate outfit, capped at
  ±0.15. That's enough to reorder close calls, never enough to override hard rules (clean,
  weather, formality, avoid-pairs). The bonus ramps from 0 to full over the first 30 signals,
  so day one behaves exactly like the rules.
- **Exploring:** Thompson sampling. The weights used for a given day and moment are drawn
  from the model's uncertainty, seeded by (date, occasion), so the page stays the same within
  a day. Uncertain preferences get tried; settled ones stop wobbling.
- **Comfort:** a personal temperature offset, ±1°C per report and clamped to ±6°C, applied
  before choosing the warmth band.
- **Telling the owner:** `explainPreferences()` turns strong weights into plain sentences
  ("You lean toward tonal outfits", "You rarely pick bold patterns"). The Insights page shows
  them; `why` lines can cite them.

## Code boundaries

| Piece | Where |
|---|---|
| Moments, transitions, laundry dedupe, day plans | `rules.ts`, `compose.ts`, `today.ts` (`buildDay`), `repo.ts`, `validate.ts`, `defaults.ts`, `settings.ts` |
| Preference model (pure math) | `learn.ts` |
| Feedback and model storage | `learn-store.ts` |
| Glue: log a wear and learn from it | `wear.ts` (`logWear`), used by the CLI and the web app |

The composer receives the model only as `bonus(features, item_ids)`, so the two halves meet
at one function signature.
