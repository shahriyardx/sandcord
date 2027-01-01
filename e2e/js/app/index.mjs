// A bot whose libraries load, and whose REST client exists, before connect().
import { REST } from "@discordjs/rest";
import { Client } from "discord.js";
import { connect } from "sandcord";

const early = new REST().setToken(process.env.TOKEN);
connect();
const client = new Client({ intents: [] });
client.rest.setToken(process.env.TOKEN);
const ask = async (rest) => (await rest.get("/users/@me")).id;
const plain = async () =>
  (
    await (
      await fetch("https://discord.com/api/v10/users/@me", {
        headers: { authorization: `Bot ${process.env.TOKEN}` },
      })
    ).json()
  ).id;
console.log(
  JSON.stringify(
    await Promise.all(
      [early, new REST().setToken(process.env.TOKEN), client.rest]
        .map(ask)
        .concat(plain())
        .map((p) => p.catch((e) => e.message)),
    ),
  ),
);
