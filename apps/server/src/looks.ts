// Names and pictures for made-up people.
import data from "./data/faces.json";
import symbols from "./data/icons.json";

/** 152 small pictures from DiceBear (dicebear.com). All of these styles are CC0: free for every use. They are packed in, so no person's name goes to a website. */
export const faces = new Map(Object.entries(data as Record<string, string>));
/** 75 icons for servers. See data/LICENSES.md. */
export const icons = new Map(Object.entries(symbols as Record<string, string>));
const HASHES = [...faces.keys()];
const ICONS = [...icons.keys()];

const words = (text: string) => text.trim().split(/\s+/);
const FIRST = words(
  `Noah Maya Leo Aisha Luca Hana Omar Zoe Mateo Priya Finn Yuki Elias Nina Kai Sofia Ravi Clara Jonas Amara Theo Mila Diego Ines Arjun Freya Hugo Leila Oscar Tara Milo Anya Felix Rosa Ivan Chloe Samir Emma Tomas Naomi Adrian Lucia Ethan Farah Oliver Mei Jamal Greta Victor Lena Caleb Nadia Marco Ivy Rayan Elsa Dylan Sara Niko Alma Jasper Rina Malik Eva Kenji Paula Owen Zara Emil Dina Hassan Ruby Pablo Iris Tariq Wren Anton Bella Rohan Molly`,
);
const LAST = words(
  `Carter Silva Novak Khan Meyer Rossi Tanaka Lopez Berg Ahmed Clarke Kim Moreau Singh Walsh Costa Lindqvist Park Haddad Reyes Fischer Rahman Doyle Nguyen Petrov Santos Hughes Kaya Marsh Ito`,
);
const MOOD = words(
  `sleepy pixel night lunar neon frozen lazy cosmic velvet silent turbo cloudy retro feral salty golden electric foggy wild hollow crimson quantum tiny drowsy moody lofi spicy static misty rogue`,
);
const THING = words(
  `fox raven otter panda koala wolf moth lynx gecko owl comet waffle noodle mango pickle toast cactus biscuit ramen turnip pancake goblin wizard ghost pirate samurai robot viking bandit ninja glitch echo ember frost nova storm byte orbit vortex shadow`,
);
const SHINE = ["✨", "🌙", "☁️", "🍓", "🌸", "🔥", "♡", "☾", "🎧", "🐸"];

const pick = <T>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)]!;
const maybe = (chance: number) => Math.random() < chance;
const number = () =>
  pick([
    String(Math.floor(Math.random() * 90) + 10),
    String(1995 + Math.floor(Math.random() * 15)),
    String(Math.floor(Math.random() * 10)),
  ]);
const big = (w: string) => w[0]!.toUpperCase() + w.slice(1);

/** The ways in which people make their names: the unique name, and the name that shows. */
const WAYS: (() => [string, string | null])[] = [
  () => {
    const f = pick(FIRST);
    const l = pick(LAST);
    return [`${f}${pick([".", "_", ""])}${maybe(0.5) ? l : l[0]}`, maybe(0.4) ? `${f} ${l}` : f];
  },
  () => {
    const f = pick(FIRST);
    return [`${f}${pick(["", "_", "."])}${number()}`, maybe(0.3) ? `${f} ${pick(SHINE)}` : f];
  },
  () => {
    const f = pick(FIRST);
    return [`${pick(["its", "just", "hey", "im", "not", "the.real."])}${f}`, f.toLowerCase()];
  },
  () => {
    const m = pick(MOOD);
    const t = pick(THING);
    return [
      `${m}${pick(["", "", "_", "."])}${t}`,
      pick([null, `${big(m)} ${big(t)}`, big(t), `${m} ${t} ${pick(SHINE)}`]),
    ];
  },
  () => {
    const t = pick(THING);
    return [
      `${pick(["mr", "lil", "captain", "dj", "sir", "ms"])}${pick(["", "."])}${t}`,
      pick([null, big(t), t.toUpperCase()]),
    ];
  },
  () => {
    const f = pick(FIRST);
    const m = pick(MOOD);
    return [`${m}${f}`, pick([f, `${f} ${pick(SHINE)}`, null])];
  },
];

/** Most people are online, but not all, as in a real server. */
const STATUSES = [
  "online",
  "online",
  "online",
  "online",
  "idle",
  "idle",
  "dnd",
  "offline",
  "offline",
  "offline",
] as const;
export const newStatus = () => pick([...STATUSES]);
/** A new person who looks real. `taken` holds the names in use, and gets the new one. */
export function newLook(taken: Set<string>): {
  username: string;
  global_name: string | null;
  avatar: string | null;
} {
  const [raw, global_name] = pick(WAYS)();
  const name = raw.toLowerCase();
  let username = name;
  while (taken.has(username)) {
    username = `${name}${Math.floor(Math.random() * 10_000)}`;
  }
  taken.add(username);
  return {
    username,
    global_name: maybe(0.15) ? null : global_name,
    avatar: maybe(0.86) ? pick(HASHES) : null,
  };
}
export const newFace = () => pick(HASHES);
export const newIcon = () => pick(ICONS);
