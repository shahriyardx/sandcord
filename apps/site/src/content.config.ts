import { defineCollection } from "astro:content";
import { readFile } from "node:fs/promises";
import { z } from "astro/zod";

const FILE = new URL("../../../docs/guide.md", import.meta.url);
const REPO = "https://github.com/shahriyardx/sandcord/blob/main/";
export const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^\w\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-");
const plain = (s: string) =>
  s
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/[`*]/g, "")
    .replace(/\s+/g, " ")
    .trim();

/** What search engines show for a page. A new part of the guide works without a line here: it then gets its own first words. */
const SEARCH: Record<string, [title: string, description: string]> = {
  "test-from-the-terminal": [
    "Test a Discord bot from the terminal, in CI or with an AI agent",
    "All sandcord commands: join, send, run, click and more. Use them in a script or in GitHub Actions. A command fails if your Discord bot does not answer.",
  ],
  "test-a-python-bot-with-pytest": [
    "Test a Discord bot with pytest: discord.py, hikari, py-cord, disnake, nextcord",
    "Write automatic tests for a Python Discord bot. People join, write, click and use slash commands, and you check what the bot does. No alt account.",
  ],
  "make-discord-fail": [
    "Test how your Discord bot handles errors, rate limits and outages",
    "Give your Discord bot an error 500, a 429, a slow answer or a server outage on your own computer, and see what it does.",
  ],
  "more-libraries": [
    "Connect py-cord, disnake, nextcord and other bot libraries",
    "The lines that connect a py-cord, disnake, nextcord, hikari or discord.js bot to sandcord, a Discord sandbox on your own computer.",
  ],
  "voice-bots": [
    "Test a Discord voice or music bot on your own computer",
    "Connect a voice bot made with discord.py or @discordjs/voice to sandcord. It can join a channel, play and record real sound.",
  ],
  settings: [
    "Settings of sandcord: port, host, password and data",
    "The flags and variables of sandcord. Change the port, the host, the password and the folder for its data.",
  ],
  docker: [
    "Run sandcord with Docker",
    "Start the Discord sandbox with docker compose, and keep it closed for other computers.",
  ],
  "log-in-with-discord-and-linked-roles": [
    "Test Log in with Discord and linked roles on localhost",
    "Use the OAuth2 login of Discord on your own computer. Give your website the addresses of sandcord and choose who logs in. Linked roles work too.",
  ],
  "pictures-do-not-load-in-the-bot": [
    "Pictures do not load in the bot: what to do",
    "Some bots refuse pictures from local addresses such as 127.0.0.1. How to let your Discord bot load the pictures of sandcord while you develop.",
  ],
  "other-computers": [
    "Use sandcord from other computers",
    "Open sandcord to other computers with a password, and connect a Discord bot that runs on another machine. What to know about safety.",
  ],
  limits: [
    "Limits of sandcord: what is different from Discord",
    "What sandcord does not have, and what works a little differently from real Discord: voice encryption, calls, activities, rate limits and AutoMod.",
  ],
};

/** docs/guide.md is the one source. Each "##" part of it is a page here. */
const guide = defineCollection({
  schema: z.object({
    title: z.string(),
    seo: z.string().optional(),
    description: z.string(),
    order: z.number(),
  }),
  loader: {
    name: "guide",
    load: async ({ store, parseData, renderMarkdown, watcher }) => {
      const load = async () => {
        store.clear();
        const parts = (await readFile(FILE, "utf8"))
          .split(/^## /m)
          .slice(1)
          .map((p) => {
            const [title, ...rest] = p.split("\n");
            return { title: title!.trim(), body: rest.join("\n").trim() };
          });
        const pages = new Set(parts.map((p) => slug(p.title)));
        for (const [order, { title, body }] of parts.entries()) {
          const text = body
            .replace(/\]\(#([\w-]+)\)/g, (all, id) => (pages.has(id) ? `](/guide/${id}/)` : all))
            .replace(/\]\(\.\.\/([^)]+)\)/g, `](${REPO}$1)`);
          // The first text that is not a table, a list or code tells search engines what the page is about.
          const first = plain(
            body
              .replace(/```[\s\S]*?```/g, "")
              .split(/\n\n+/)
              .filter((p) => /^[A-Z`]/.test(p))
              .join(" ")
              .replace(/:(?= |$)/g, "."),
          );
          const id = slug(title);
          const [seo, description] = SEARCH[id] ?? [
            undefined,
            first.length > 155 ? `${first.slice(0, 152).replace(/\s\S*$/, "")}…` : first,
          ];
          store.set({
            id,
            data: await parseData({
              id,
              data: { title: title.replace(/"/g, ""), seo, description, order },
            }),
            body: text,
            rendered: await renderMarkdown(text.replace(/^###(?= )/gm, "##")),
          });
        }
      };
      await load();
      watcher?.add(FILE.pathname);
      watcher?.on("change", (path) => {
        if (path === decodeURI(FILE.pathname)) {
          void load();
        }
      });
    },
  },
});
export const collections = { guide };
