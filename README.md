# fakecord

A fake Discord on your own computer. Test your bot with no alt account.

## Start

    bun install
    bun start

Open http://localhost:4500/admin.

## Connect a bot

Add two lines before the code that creates the bot. Then run the bot as usual.

Python (discord.py, hikari):

    import fakecord
    fakecord.connect()

JavaScript (discord.js):

    import { connect } from "fakecord";
    connect();

Your bot can keep its token. Fakecord reads the bot's ID from it and does not store it.
Set `FAKECORD=off` to use real Discord.

Other languages: set the API address to `http://127.0.0.1:4500/api/v10` in your
bot. Nothing stops such a bot from using real Discord if you set it wrong.

## Limits

- `FAKECORD_PASSWORD` protects the web page and its API. It does not protect the
  bot API: anyone who can reach the port can log in as a fake bot.
- discord.js ignores a member join that happened while it was offline. Real
  Discord has the same effect.

## Tests

    bun run setup
    bun run test

## Folders

| Folder | What it is |
|---|---|
| `apps/server` | The fake Discord server |
| `packages/fakecord-js` | The `fakecord` helper for JavaScript bots |
| `packages/fakecord-python` | The `fakecord` helper for Python bots |
| `e2e` | Tests with real bots |
