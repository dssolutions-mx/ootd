# Set up ootd with Grok Bot

Grok Bot (xAI's agent, in beta since August 2026 on SuperGrok Heavy) gives your account a persistent cloud computer with a terminal, a filesystem and a browser. You chat with it from the Grok app. That makes it a natural home for `ootd`: Grok runs the CLI on its computer, and you get dressed from your phone.

**Be aware:** Grok Bot is a beta, and the capabilities below haven't been verified on every account. Step 1 checks them on yours before you invest any time. Everything except the scheduled messages has a fallback.

About 15 minutes, plus however long it takes to photograph your closet.

## 1. Smoke test

Paste this to Grok:

> Before we set anything up, check a few things on your computer and report back:
> 1. Run `node -v`. I need Node 22.18 or newer.
> 2. Check that you can reach the internet over HTTPS: registry.npmjs.org, api.open-meteo.com, and (for cloud mode) neon.tech and vercel-storage.com.
> 3. I'll send you a photo next. Tell me the file path where it lands, and whether you can pass that path to a terminal command.
> 4. Can you run a task on a schedule (for example every day at 7:00) and message me first?

Then send any photo.

What the answers mean:

| Check | If it fails |
|---|---|
| Node 22.18+ | Ask Grok to install the current Node LTS (with nvm or the system package manager) and run `node -v` again. |
| Internet | `ootd` can't install or get the weather. Without neon.tech and vercel-storage.com, use local mode. |
| Photo as a file | You can still add clothes by describing them, but labeling from photos is the point. Wait for this to work before cataloging. |
| Scheduling | Everything still works. You just ask "outfit?" each morning instead of getting a message at 7:00. |

## 2. Install

Ask Grok to run:

```sh
git clone https://github.com/dssolutions-mx/ootd.git && cd ootd
npm install && npm run build
npm link                             # puts the `ootd` command on your PATH
```

If `npm link` fails with a permissions error, have Grok set a user-level npm prefix (`npm config set prefix ~/.npm-global` and add `~/.npm-global/bin` to `PATH`) and try again. (Once `ootd` is published to npm, `npm i -g ootd` does all of this.)

## 3. Choose where your data lives

**Cloud mode (recommended).** Your closet lives in your own free Neon database and a private Vercel Blob store, not inside the bot's computer. If the beta changes, resets or ends, your data doesn't go with it, and a web app can read the same closet later.

1. On your own computer, follow [setup-cloud.md](setup-cloud.md) up to the point where you have `OOTD_DATABASE_URL` and `OOTD_BLOB_READ_WRITE_TOKEN`.
2. Give the two values to Grok and ask it to save them:

   ```sh
   mkdir -p ~/.ootd
   cat >> ~/.ootd/.env <<'EOF'
   OOTD_DATABASE_URL=postgres://...
   OOTD_BLOB_READ_WRITE_TOKEN=vercel_blob_rw_...
   EOF
   chmod 600 ~/.ootd/.env
   ```

   `ootd` loads `~/.ootd/.env` automatically. These two values give full access to your closet data, and pasting them in chat stores them in that conversation. If that bothers you, rotate them afterwards (see [setup-cloud.md](setup-cloud.md#keep-the-keys-safe)).

**Local mode.** Skip this step. The data lives in `~/.ootd` on Grok's computer. Fine for trying it out; just know it's tied to that computer, and moving to cloud later means starting your closet over (there's no migration tool in v1).

## 4. Initialize

Ask Grok to run, with your city:

```sh
ootd init --city "Lisbon"
```

The reply should show `"db": "neon", "photos": "blob"` in cloud mode, or `"db": "pglite", "photos": "local"` in local mode. Don't add `--sample` here: sample items are for demos and would mix into your real closet.

## 5. Give Grok the skill

The instructions Grok follows ship inside the package. Ask Grok to print them:

```sh
cat ~/ootd/skills/ootd/SKILL.md   # or wherever Grok cloned the repo
```

Then make them standing instructions, whichever way your account supports:

- paste the file into Grok's custom or project instructions, or
- tell Grok: "Read that file and follow it every time we talk about clothes, outfits or laundry."

The file is also on GitHub at [skills/ootd/SKILL.md](../skills/ootd/SKILL.md).

Then tell Grok your normal week, for example: "Monday to Friday office, Saturday casual, Sunday relaxed." It saves that as your routine.

## 6. Add your closet

- Lay out 5 to 10 pieces on a bed or the floor, in good light, on a plain background, and send one photo.
- Grok adds each piece and confirms with one line per piece. Correct anything in plain words: "#12 is olive, not green."
- Do it in batches over a few days: tops and bottoms first, then shoes, then outerwear and accessories. Don't skip shoes: without them Grok can't finish an outfit.

## 7. Schedule it (if step 1 said yes)

Ask Grok:

> Every day at 7:00, run the ootd morning flow and send me the outfit.
> Every Sunday at 18:00, send me my ootd closet report.

Dates in `ootd` follow your city's timezone, so make sure the 7:00 is your 7:00.

If scheduling isn't available, just message "outfit?" in the morning and "closet report" when you're curious.

## Daily use

| You send | Grok does |
|---|---|
| "outfit?" | Proposes today's outfit |
| ✅ | Logs it |
| 🔄 | Another option |
| "not that shirt" | Leaves it out today and re-picks |
| "these don't go together" | Never pairs them again |
| ❤️ | Saves the combo as a favorite |
| "client dinner tonight" | Re-picks for the new occasion |
| "I wore the grey hoodie and jeans" | Logs what you actually wore |
| "did laundry" | Resets wash counts |
| "gave away the red sweater" | Retires it |

## Troubleshooting

- **`ootd: command not found`:** the npm global `bin` folder isn't on `PATH`. Ask Grok to run `npm prefix -g` and add its `bin` subfolder to `PATH`.
- **Weather is missing from the message:** no city is set. "Set my city to Lisbon."
- **A database or blob error:** check that `~/.ootd/.env` holds both values with no extra spaces or line breaks, and that Grok's computer can reach neon.tech and vercel-storage.com.
- **Grok proposes something you don't own:** remind it to follow the ootd skill. It must only propose pieces from `ootd today`.
