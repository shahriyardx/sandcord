import { getCollection } from "astro:content";

const SITE = "https://sandcord.com";
const ABOUT = `# sandcord

> sandcord is a Discord sandbox on your own computer, for testing Discord bots. A real bot connects to it and works as always. You, a script or an AI agent play the members, with no alt account and no test server.

- It is an app, not a library. It runs on Bun: \`curl -fsSL https://bun.sh/install | bash\`
- Install: \`pip install sandcord\` or \`npm install -g sandcord\`. Start: \`sandcord start\`. Then open http://localhost:4500
- A bot connects with the API address \`http://127.0.0.1:4500/api/v10\`. Its token stays the same.
- It works with discord.py, discord.js, hikari, py-cord, disnake and nextcord.
- Every action is also a command, for example \`sandcord join dave --expect "Welcome dave!"\`. Exit code 2 means that the bot did not answer.
- It is free and open source (MIT). It is not made by Discord and has no connection to it.
`;
const pages = async () =>
  (await getCollection("guide")).sort((a, b) => a.data.order - b.data.order);
const text = (s: string) =>
  new Response(s, { headers: { "content-type": "text/plain; charset=utf-8" } });

export const short = async () =>
  text(`${ABOUT}
## Guide

- [Get started](${SITE}/guide/): Install sandcord, start it and connect a bot
${(await pages()).map((p) => `- [${p.data.title}](${SITE}/guide/${p.id}/): ${p.data.description}`).join("\n")}

## Optional

- [The whole guide as one text](${SITE}/llms-full.txt)
- [Source code](https://github.com/shahriyardx/sandcord)
`);
export const full = async () =>
  text(
    `${ABOUT}\n${(await pages()).map((p) => `## ${p.data.title}\n\n${p.body!.replaceAll("](/guide/", `](${SITE}/guide/`)}`).join("\n\n")}\n`,
  );
