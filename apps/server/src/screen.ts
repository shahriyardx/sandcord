// The start screen in the terminal, and one line for each thing that a bot does.

// The logo of assets/logo.svg in small squares: o is the bubble, # is the sand.
const LOGO = ["....oooo....", "..oooooooo..", ".oooooooooo.", ".oooooooooo.", "oooooooooooo", "oo###ooooooo", "######ooooo#", "############", ".##########.", ".##########.", "##########..", "##..####...."];
const LETTERS: Record<string, string[]> = {
  S: [" ####", "#    ", " ### ", "    #", "    #", "#### "], A: [" ### ", "#   #", "#   #", "#####", "#   #", "#   #"], N: ["#   #", "##  #", "# # #", "#  ##", "#   #", "#   #"], D: ["#### ", "#   #", "#   #", "#   #", "#   #", "#### "],
  C: [" ####", "#    ", "#    ", "#    ", "#    ", " ####"], O: [" ### ", "#   #", "#   #", "#   #", "#   #", " ### "], R: ["#### ", "#   #", "#   #", "#### ", "#  # ", "#   #"],
};
const NAME = Array.from({ length: 6 }, (_, y) => [..."SANDCORD"].map((x) => LETTERS[x]![y]).join(" "));

const deep = /truecolor|24bit/.test(process.env.COLORTERM ?? "");
const ink = (rgb: string, small: number) => (deep ? `2;${rgb}` : `5;${small}`);
const SAND = ink("242;180;86", 215), BUBBLE = ink("138;106;60", 137), WHITE = ink("247;244;238", 255), GRAY = ink("140;137;146", 245), GREEN = ink("35;165;90", 35), RED = ink("242;63;67", 203);
const paint = (color: boolean) => (text: string, front: string, bold = false) => (color ? `\x1b[${bold ? "1;" : ""}38;${front}m${text}\x1b[0m` : text);

/** Two squares above each other fit in one letter of the terminal. */
function draw(rows: string[], colors: Record<string, string>, color: boolean): string[] {
  const out: string[] = [];
  for (let y = 0; y < rows.length; y += 2) out.push([...rows[y]!].map((_, x) => {
    const up = colors[rows[y]![x]!], down = colors[rows[y + 1]?.[x] ?? ""];
    if (!up && !down) return " ";
    if (!color) return up && down ? "█" : up ? "▀" : "▄";
    if (up === down) return `\x1b[38;${up}m█\x1b[0m`;
    return up && down ? `\x1b[38;${up};48;${down}m▀\x1b[0m` : `\x1b[38;${up ?? down}m${up ? "▀" : "▄"}\x1b[0m`;
  }).join(""));
  return out;
}

export interface Info { version: string; page: string; bot: string; data: string }
export function screen(i: Info, o: { art: boolean; color: boolean; width: number }): string {
  const p = paint(o.color), about = "A Discord sandbox on your computer", rows: string[] = [];
  if (o.art) {
    const logo = draw(LOGO, { o: BUBBLE, "#": SAND }, o.color), wide = o.width >= 66;
    const name = wide ? ["", ...draw(NAME, { "#": WHITE }, o.color), "", `${p(about, GRAY)}  ${p(`v${i.version}`, SAND)}`] : ["", "", `${p("sandcord", WHITE, true)}  ${p(`v${i.version}`, SAND)}`, p(about, GRAY)];
    rows.push("", ...logo.map((l, y) => `  ${l}${wide ? "   " : "  "}${name[y] ?? ""}`), "");
  } else rows.push(`sandcord ${i.version} is running.`, "");
  const row = (label: string, text: string, bold = true) => `  ${p(label.padEnd(13), GRAY)}${p(text, bold ? WHITE : GRAY, bold)}`;
  rows.push(row("Discord", i.page), row("Admin", `${i.page}/admin`), row("Developers", `${i.page}/developers`), "", row("Bot address", i.bot), row("Data", i.data, false), "", `  ${p("Press Ctrl+C to stop.", GRAY)}`);
  if (o.art) rows.push("");
  return rows.join("\n");
}

export function line(at: string, who: string, what: string, color: boolean): string {
  const p = paint(color), clean = (s: string) => s.replace(/[\x00-\x1f\x7f-\x9f]/g, ""), on = what === "connected" || what === "resumed" || what === "voice connected";
  const [mark, ink] = on ? ["●", GREEN] : what === "disconnected" ? ["○", GRAY] : ["▲", SAND];
  return `  ${p(new Date(at).toTimeString().slice(0, 8), GRAY)}  ${p(mark, ink)} ${p(clean(who), WHITE, true)} ${p(clean(what), on ? WHITE : GRAY)}`;
}
export function update(latest: string, have: string, command: string, color: boolean): string {
  const p = paint(color);
  return `  ${p("▲", SAND)} ${p(`sandcord ${latest} is out.`, WHITE, true)} ${p(`You have ${have}. Update:`, GRAY)} ${p(command, SAND)}`;
}
export const problem = (why: string, color: boolean, title = "sandcord could not start") => `${paint(color)(`✖ ${title}`, RED, true)}\n  ${why.replaceAll("\n", "\n  ")}`;
