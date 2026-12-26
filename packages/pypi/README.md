# sandcord

A Discord sandbox on your own computer. Test your bot with no alt account.

```bash
uvx sandcord start
```

Then open <http://localhost:4500>. Or install it: `uv tool install sandcord` or `pipx install sandcord`, and run
`sandcord start`. `sandcord help` shows the flags, for example `--port` and `--host`.

Show your bot the address. hikari:

```python
bot = hikari.GatewayBot(token, rest_url="http://127.0.0.1:4500/api/v10")
```

The page <http://localhost:4500/developers> has the lines for discord.py and the others.
