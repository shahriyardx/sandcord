# sandcord

A Discord sandbox on your own computer. Test your bot with no alt account.

```bash
npx sandcord start
```

Then open <http://localhost:4500>. Or install it: `npm install -g sandcord`, and run
`sandcord start`. `sandcord help` shows the flags, for example `--port` and `--host`.

Show your bot the address. discord.js:

```js
const client = new Client({
  intents: [/* your intents */],
  rest: { api: "http://127.0.0.1:4500/api", cdn: "http://127.0.0.1:4500/cdn" },
});
```

The page <http://localhost:4500/developers> has the lines for the other libraries.
