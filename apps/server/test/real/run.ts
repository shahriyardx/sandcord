import { steps } from "./steps.ts";

export type Answer = {
  step: string;
  status: number /** x-ratelimit-limit and x-ratelimit-reset-after. */;
  limit: string | null;
  body: unknown;
};
export const nameOf = (s: (typeof steps)[number]) => {
  const t = s.raw ?? (s.body === undefined ? "" : JSON.stringify(s.body));
  return `${s.method} ${s.path} ${t.replace(/(.)\1{29,}/g, (all, c) => `${c}*${all.length}`).slice(0, 400)}`.trim();
};
/** Takes out all that is private or different each time. A text stays only if we sent it, or if it is an error. */
export function clean(v: any, sent: Set<string>, error: boolean): any {
  if (Array.isArray(v)) {
    return v.slice(0, error ? undefined : 5).map((x) => clean(x, sent, error));
  }
  if (v && typeof v === "object") {
    return Object.fromEntries(
      Object.entries(v).map(([k, x]) => [
        error || !/\d{17}/.test(k) ? k : "<id>",
        clean(x, sent, error),
      ]),
    );
  }
  if (typeof v !== "string") {
    return v;
  }
  if (/^\d{17,20}$/.test(v)) {
    return "<id>";
  }
  if (/^\d{4}-\d\d-\d\dT/.test(v)) {
    return "<time>";
  }
  if (error) {
    return v.replace(/\d{17,20}/g, "<id>").replace(/\d{4}-\d\d-\d\dT[\d:.+Z-]+/g, "<time>");
  }
  return sent.has(v) || v === "" || /^\d{1,16}$/.test(v)
    ? v
    : /^[A-Z_]+$/.test(v) && v.length > 3
      ? v
      : /^(https?|wss?):/.test(v)
        ? "<url>"
        : "<text>";
}
const at = (o: any, path: string) => path.split(".").reduce((x, k) => x?.[k], o);

/** Sends all steps. `wait` runs before each one, and sees the answer before it. `made` hears about each new thing. */
export async function run(
  send: (
    method: string,
    path: string,
    body: string | undefined,
  ) => Promise<{ status: number; headers: Headers; body: any }>,
  vars: Record<string, string>,
  wait: (n: number) => Promise<void> = async () => {},
  made: (name: string, id: string) => void = () => {},
): Promise<Answer[]> {
  const out: Answer[] = [];
  const sent = new Set<string>();
  const fill = (text: string) => text.replace(/\{(\w+)\}/g, (all, k) => vars[k] ?? all);
  const note = (v: unknown): void => {
    if (typeof v === "string") {
      sent.add(v);
    } else if (v && typeof v === "object") {
      Object.values(v).forEach(note);
    }
  };
  for (const [n, s] of steps.entries()) {
    const path = fill(s.path);
    const body = s.raw ?? (s.body === undefined ? undefined : fill(JSON.stringify(s.body)));
    if (/\{[a-z]\w*\}/.test(path + (s.raw ? "" : (body ?? "")))) {
      out.push({ step: nameOf(s), status: 0, limit: null, body: "not sent" });
      continue;
    }
    note(s.body);
    await wait(n);
    const r = await send(s.method, path, body);
    if (r.status < 300) {
      for (const [k, from] of Object.entries(s.save ?? {})) {
        const v = at(r.body, from);
        if (v) {
          vars[k] = String(v);
          made(k, vars[k]!);
        }
      }
    }
    const [most, after] = ["x-ratelimit-limit", "x-ratelimit-reset-after"].map((h) =>
      r.headers.get(h),
    );
    out.push({
      step: nameOf(s),
      status: r.status,
      limit: most ? `${most} in ${Math.round(Number(after))}s` : null,
      body: clean(r.body, sent, r.status >= 400),
    });
  }
  return out;
}
