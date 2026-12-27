# sandcord

A Discord sandbox on your own computer, for testing Discord bots. Your real bot connects to
it and works as always. You play the members: join, chat, press buttons, use commands and
get banned. You need no alt account and no test server.

[Website](https://sandcord.com) · [Guide](https://sandcord.com/guide/) · [Video, 3 minutes](https://youtu.be/hlsuMIbgt3I) · [Source code](https://github.com/shahriyardx/sandcord)

## Install

sandcord needs [Bun](https://bun.sh) 1.4 or newer.

```bash
npm install -g sandcord
sandcord start
```

Then open <http://localhost:4500>, and right-click anything to see what you can do.
To try it with no install, use `npx sandcord start`.

## Connect your bot

```js
const client = new Client({
  intents: [/* your intents */],
  rest: { api: "http://127.0.0.1:4500/api", cdn: "http://127.0.0.1:4500/cdn" },
});
```

Your token stays the same. Remove the `rest` line to go back to real Discord.
The guide has [other libraries](https://sandcord.com/guide/more-libraries/) and [voice bots](https://sandcord.com/guide/voice-bots/).

## Test from a script

Every action is also a command. It fails if the bot does not answer.

```bash
sandcord join dave --expect "Welcome dave!"
sandcord run /ping --as dave --expect pong
```

See [all commands](https://sandcord.com/guide/test-from-the-terminal/), also for CI and AI agents.

## Good to know

- Tested on Linux. It should also run on Windows, but that is not tested yet.
- Only your computer can open it, and it does not store your bot token.
- MIT license. sandcord is not made by Discord and has no connection to it.
