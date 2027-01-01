// Events of a server: the list, and the three steps to make one.

import { P } from "@sandcord/server/src/permissions.ts";
import { type ReactNode, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Textarea } from "@/components/ui/textarea";
import { as, control, useLoad } from "./api.ts";
import { Choice } from "./controls.tsx";
import { inviteLink } from "./extras.tsx";
import {
  Bell,
  CalendarDays,
  Check,
  IdCard,
  LogOut,
  MapPin,
  MoreHorizontal,
  Pencil,
  Radio,
  Trash2,
  Upload,
  UsersRound,
  Volume2,
} from "./icons.tsx";
import { copy } from "./members.tsx";
import { GuildSettings } from "./settings.tsx";
import { can, type Guild, type MenuItem, set, toast, type User, useStore } from "./store.ts";
import { Avatar, CloseButton, closeModal, confirm, Dialog, openMenu, openModal } from "./ui.tsx";

const local = (ms: number) => {
  const d = new Date(ms);
  return new Date(ms - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};
const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const NTH = ["first", "second", "third", "fourth", "fifth"];
const WORKDAYS = [0, 1, 2, 3, 4];
/** The choices for "how often". They follow the first day of the event. The text has the days of the person, and the rule has those of UTC, as Discord wants. */
export function repeats(start: string): { label: string; rule: object | null }[] {
  const d = new Date(start);
  const here = (d.getDay() + 6) % 7;
  const day = (d.getUTCDay() + 6) % 7;
  const nth = (date: number) => Math.ceil(date / 7);
  const rule = (frequency: number, more: object, interval = 1) => ({
    start: d.toISOString(),
    frequency,
    interval,
    ...more,
  });
  return [
    { label: "Does not repeat", rule: null },
    { label: `Weekly on ${DAYS[here]}`, rule: rule(2, { by_weekday: [day] }) },
    { label: `Every other ${DAYS[here]}`, rule: rule(2, { by_weekday: [day] }, 2) },
    {
      label: `Monthly on the ${NTH[nth(d.getDate()) - 1]} ${DAYS[here]}`,
      rule: rule(1, { by_n_weekday: [{ n: nth(d.getUTCDate()), day }] }),
    },
    {
      label: `Annually on ${d.toLocaleDateString("en-US", { month: "long", day: "numeric" })}`,
      rule: rule(0, { by_month: [d.getUTCMonth() + 1], by_month_day: [d.getUTCDate()] }),
    },
    ...(here < 5
      ? [
          {
            label: "Every weekday (Monday to Friday)",
            rule: rule(3, { by_weekday: WORKDAYS.map((x) => (x + day - here + 7) % 7) }),
          },
        ]
      : []),
  ];
}
/** The place of a rule in this list, or -1 for a rule that a bot made in another way. */
export function repeatOf(start: string, rule: any): number {
  const key = (r: any) =>
    r &&
    JSON.stringify(
      [r.frequency, r.interval, r.by_weekday, r.by_n_weekday, r.by_month, r.by_month_day].map(
        (x) => x ?? null,
      ),
    );
  return rule ? repeats(start).findIndex((x) => key(x.rule) === key(rule)) : 0;
}
const clockText = (d: Date) =>
  d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
/** "Today at 7:00 PM", or the date when it is far. */
export function eventDay(iso: string, now = Date.now()): string {
  const d = new Date(iso);
  const days = Math.round(
    (new Date(iso).setHours(0, 0, 0, 0) - new Date(now).setHours(0, 0, 0, 0)) / 86400_000,
  );
  const n = d.getDate();
  const end = n % 100 > 10 && n % 100 < 14 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th");
  if (days === 0 || days === 1) {
    return `${days ? "Tomorrow" : "Today"} at ${clockText(d)}`;
  }
  return `${d.toLocaleDateString("en-US", { weekday: "short" })} ${d.toLocaleDateString("en-US", { month: "short" })} ${n}${end}${d.getFullYear() === new Date(now).getFullYear() ? "" : `, ${d.getFullYear()}`} · ${clockText(d)}`;
}
/** The times to choose from. `now` is the chosen time, which can be another one. */
export const clocks = (now: string) =>
  [
    ...new Set([
      ...Array.from(
        { length: 48 },
        (_, i) => `${String(i >> 1).padStart(2, "0")}:${i % 2 ? "30" : "00"}`,
      ),
      now,
    ]),
  ]
    .sort()
    .map((value) => ({ value, label: clockText(new Date(`2027-01-01T${value}`)) }));
interface Plan {
  place: "" | "stage" | "voice" | "else";
  channel: string;
  location: string;
  name: string;
  start: string;
  end: string /** The place in `repeats`. -1 keeps the old rule. */;
  repeat: number;
  description: string;
  image: string;
}
/** What goes to the API. */
export function eventBody(v: Plan) {
  const out = v.place === "else";
  return {
    name: v.name.trim(),
    description: v.description || null,
    privacy_level: 2,
    entity_type: out ? 3 : v.place === "stage" ? 1 : 2,
    channel_id: out ? null : v.channel,
    ...(out ? { entity_metadata: { location: v.location.trim() } } : {}),
    scheduled_start_time: new Date(v.start).toISOString(),
    scheduled_end_time: out ? new Date(v.end).toISOString() : null,
    ...(v.repeat < 0 ? {} : { recurrence_rule: repeats(v.start)[v.repeat]?.rule ?? null }),
    ...(v.image ? { image: v.image } : {}),
  };
}

export const editEvent = (g: Guild, e?: any) =>
  set({ question: <EventForm key={Math.random()} g={g} e={e} />, menu: null });
const Row = ({
  label,
  must,
  about,
  children,
}: {
  label: string;
  must?: boolean;
  about?: string;
  children: ReactNode;
}) => (
  <div className="grid min-w-0 gap-2">
    <div>
      <b className="text-base font-medium text-white">
        {label}
        {must && <span className="text-destructive"> *</span>}
      </b>
      {about && <p className="text-sm text-muted-foreground">{about}</p>}
    </div>
    {children}
  </div>
);
/** A day and a time, next to each other. */
function When({
  name,
  value,
  onChange,
}: {
  name: string;
  value: string;
  onChange: (v: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const d = new Date(value);
  const clock = value.slice(11, 16);
  return (
    <div className="grid grid-cols-2 gap-4">
      <Row label={`${name} Date`} must>
        <Popover open={open} onOpenChange={setOpen} modal>
          <PopoverTrigger asChild>
            <Button
              type="button"
              variant="outline"
              aria-label={`${name} Date`}
              className="justify-between font-normal"
            >
              {d.toLocaleDateString("en-US", { dateStyle: "medium" })}
              <CalendarDays size={18} />
            </Button>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-auto p-1">
            <Calendar
              mode="single"
              selected={d}
              defaultMonth={d}
              onSelect={(x) => {
                if (x) {
                  onChange(`${local(x.getTime()).slice(0, 10)}T${clock}`);
                }
                setOpen(false);
              }}
            />
          </PopoverContent>
        </Popover>
      </Row>
      <Row label={`${name} Time`} must>
        <Choice
          label={`${name} Time`}
          className="w-full"
          value={clock}
          onChange={(x) => onChange(`${value.slice(0, 10)}T${x}`)}
          list={clocks(clock)}
        />
      </Row>
    </div>
  );
}
function Cover({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <Row
      label="Cover Image"
      about="We recommend an image that's at least 800px wide and 320px tall."
    >
      {value && <img src={value} alt="" className="max-h-44 w-full rounded-lg object-cover" />}
      <div className="flex gap-2">
        <Button type="button" size="sm" onClick={() => input.current?.click()}>
          {value ? "Change Cover Image" : "Upload Cover Image"}
        </Button>
        {value && (
          <Button type="button" size="sm" variant="secondary" onClick={() => onChange("")}>
            Remove
          </Button>
        )}
      </div>
      <input
        ref={input}
        type="file"
        aria-label="Cover Image"
        accept="image/png,image/jpeg,image/gif,image/webp"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          const r = new FileReader();
          r.onload = () => onChange(String(r.result));
          if (file) {
            r.readAsDataURL(file);
          }
          e.target.value = "";
        }}
      />
    </Row>
  );
}
/** The event, as people see it. */
function Look({
  day,
  live,
  name,
  about,
  image,
  repeat,
  place,
  out,
  creator,
  count,
  children,
}: {
  day: string;
  live?: boolean;
  name: string;
  about?: string | null;
  image?: string;
  repeat?: string;
  place?: string;
  out: boolean;
  creator?: User;
  count: number;
  children?: ReactNode;
}) {
  return (
    <article className="overflow-hidden rounded-lg border border-border bg-[var(--panel)]">
      {image && <img src={image} alt="" className="max-h-44 w-full object-cover" />}
      <div className="grid gap-2 p-4">
        <div className="flex items-center gap-2 text-sm font-semibold text-white">
          <CalendarDays size={20} className={live ? "text-[#45a366]" : "text-[#949cf7]"} />
          <span className={live ? "text-[#45a366]" : ""}>{live ? "Happening now" : day}</span>
          <span className="flex-1" />
          {creator && <Avatar user={creator} size={20} />}
          <span
            className="flex items-center gap-1 rounded-full bg-black/40 px-2 py-0.5 text-sm font-normal"
            title="Interested"
          >
            <UsersRound size={14} />
            {count}
          </span>
        </div>
        <h3 className="text-lg font-medium text-white">{name}</h3>
        {repeat && <p className="text-sm text-muted-foreground">{repeat}</p>}
        {about && <p className="text-sm whitespace-pre-wrap">{about}</p>}
      </div>
      <div className="flex flex-wrap items-center gap-2 border-t border-border px-4 py-3 text-sm">
        {out ? <MapPin size={20} /> : <Volume2 size={20} />}
        <span className="min-w-0 flex-1 truncate">{place}</span>
        {children}
      </div>
    </article>
  );
}
/** Makes a link to the server that also names the event, and shows it. */
async function share(g: Guild, e: any, made = false): Promise<void> {
  const channel = e.channel_id ?? g.system_channel_id ?? g.channels.find((c) => c.type === 0)?.id;
  const i = await as("POST", `/channels/${channel}/invites`, { max_age: 604800 });
  const link = `${inviteLink(i.code)}?event=${e.id}`;
  set({ question: <Shared key={Math.random()} link={link} made={made} /> });
}
function Shared({ link, made }: { link: string; made: boolean }) {
  const [done, setDone] = useState(false);
  return (
    <Dialog label="Share your event">
      <div className="relative grid justify-items-center gap-3 px-6 pt-6 pb-6 text-center">
        <span className="absolute top-3 right-3">
          <CloseButton />
        </span>
        <span className="relative grid size-16 place-items-center rounded-full bg-[#121214] text-white">
          <CalendarDays size={32} />
          <i className="absolute -top-1 -right-2 text-sm text-[#5ce0d8] not-italic">✧</i>
          <i className="absolute -bottom-1 -left-3 text-lg text-[#fcc62b] not-italic">✦</i>
        </span>
        <h2 className="mt-2 text-2xl!">
          {made ? "All set. Now share your event!" : "Share your event"}
        </h2>
        <p>
          Copy the event link below to invite people to your event. This also acts as a server
          invite link.
        </p>
        <div className="flex w-full items-center gap-2 rounded-lg border border-border bg-black/20 p-1 pl-3">
          <input
            readOnly
            aria-label="Event link"
            className="min-w-0 flex-1 truncate bg-transparent outline-none"
            value={link}
            onFocus={(e) => e.target.select()}
          />
          <Button
            size="sm"
            variant={done ? "success" : "default"}
            className="w-18"
            onClick={() => {
              void copy(link);
              setDone(true);
            }}
          >
            {done ? "Copied" : "Copy"}
          </Button>
        </div>
        <small className="justify-self-start text-muted-foreground">
          Your invite link expires in 7 days.
        </small>
      </div>
    </Dialog>
  );
}
const STEPS = ["Location", "Event Info", "Review"];
function EventForm({ g, e }: { g: Guild; e?: any }) {
  const s = useStore();
  const hour = Math.ceil(Date.now() / 3600_000) * 3600_000;
  const begin = e ? Date.parse(e.scheduled_start_time) : hour + 3600_000;
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);
  const [v, setV] = useState<Plan>({
    place: e ? (["", "stage", "voice", "else"] as const)[e.entity_type as 1 | 2 | 3] : "",
    channel: e?.channel_id ?? "",
    location: e?.entity_metadata?.location ?? "",
    name: e?.name ?? "",
    start: local(begin),
    end: local(e?.scheduled_end_time ? Date.parse(e.scheduled_end_time) : begin + 7200_000),
    repeat: repeatOf(local(begin), e?.recurrence_rule),
    description: e?.description ?? "",
    image: "",
  });
  const put = (more: Partial<Plan>) => setV((old) => ({ ...old, ...more }));
  const rooms = (type: number) => g.channels.filter((c) => c.type === type);
  const kind = v.place === "stage" ? 13 : 2;
  const ready =
    step === 0
      ? v.place === "else"
        ? !!v.location.trim()
        : !!v.place && !!v.channel
      : step === 1
        ? !!v.name.trim()
        : true;
  const next = async () => {
    if (step === 1 && !e && Date.parse(v.start) < Date.now()) {
      return toast("The start is in the past.", true);
    }
    if (step === 1 && v.place === "else" && v.end <= v.start) {
      return toast("The end must be after the start.", true);
    }
    if (step < 2) {
      return setStep(step + 1);
    }
    setBusy(true);
    const { scheduled_start_time, recurrence_rule, ...body } = eventBody(v);
    const sameDays =
      !!e && v.start === local(begin) && v.repeat === repeatOf(local(begin), e.recurrence_rule);
    // An event that runs now has its start in the past. The API takes a start only when it is new.
    let saved: any;
    try {
      saved = await as(
        e ? "PATCH" : "POST",
        `/guilds/${g.id}/scheduled-events${e ? `/${e.id}` : ""}`,
        {
          ...body,
          ...(sameDays ? {} : { recurrence_rule }),
          ...(e && v.start === local(begin) ? {} : { scheduled_start_time }),
        },
      );
    } catch {
      return setBusy(false);
    }
    closeModal();
    if (e) {
      return;
    }
    // As on Discord: who makes an event is interested in it, and gets a link to share.
    void control("event/interest", { user_id: s.me, event_id: saved.id, on: true }).catch(() => {});
    await share(g, saved, true).catch(() => {});
  };
  const often = repeats(v.start);
  const place = (id: "stage" | "voice" | "else", icon: ReactNode, name: string, about: string) => (
    <label className="flex cursor-pointer gap-3 rounded-lg py-1.5">
      <RadioGroupItem
        value={id}
        aria-label={name}
        className="mt-0.5 size-5 [&_[data-slot=radio-group-indicator]]:size-5"
      />
      <span>
        <b className="flex items-center gap-1.5 text-base font-medium text-white">
          {icon}
          {name}
        </b>
        <small className="text-sm text-muted-foreground">{about}</small>
      </span>
    </label>
  );
  return (
    <Dialog label={e ? "Edit event" : "Create event"}>
      <form
        onSubmit={(x) => {
          x.preventDefault();
          if (ready && !busy) {
            void next();
          }
        }}
      >
        <ol className="grid grid-cols-3 gap-2 px-4 pt-4" aria-label="Steps">
          {STEPS.map((name, i) => (
            <li
              key={name}
              aria-current={i === step ? "step" : undefined}
              className={`border-t-4 pt-2 text-xs ${i === step ? "border-[#7984f5]" : "border-[#94949c]"} ${i === step ? "text-[#949cf7]" : "text-muted-foreground"}`}
            >
              {name}
            </li>
          ))}
        </ol>
        {step < 2 ? (
          <div className="px-4 pt-6 pb-4">
            <h2 className="text-2xl!">
              {step ? "What's your event about?" : "Where is your event?"}
            </h2>
            <p className="mt-2 text-sm text-muted-foreground">
              {step ? "Fill out the details of your event." : "So no one gets lost on where to go."}
            </p>
          </div>
        ) : (
          <div className="pt-5" />
        )}
        <div className="fields px-4!">
          {step === 0 && (
            <>
              <RadioGroup
                aria-label="Where"
                value={v.place}
                onValueChange={(x) =>
                  put({
                    place: x as Plan["place"],
                    channel: rooms(x === "stage" ? 13 : 2)[0]?.id ?? "",
                  })
                }
              >
                {rooms(13).length > 0 &&
                  place(
                    "stage",
                    <Radio size={20} />,
                    "Stage Channel",
                    "Great for larger community audio events.",
                  )}
                {place(
                  "voice",
                  <Volume2 size={20} />,
                  "Voice Channel",
                  "Hang out with voice, video, screenshare, and Go Live.",
                )}
                {place(
                  "else",
                  <MapPin size={20} />,
                  "Somewhere Else",
                  "Text channel, external link, or in-person location.",
                )}
              </RadioGroup>
              {v.place === "else" ? (
                <Row label="Enter a location" must>
                  <Input
                    autoFocus
                    aria-label="Location"
                    maxLength={100}
                    placeholder="Add a location, link, or something."
                    value={v.location}
                    onChange={(x) => put({ location: x.target.value })}
                  />
                </Row>
              ) : (
                v.place && (
                  <Row label="Select a channel" must>
                    {rooms(kind).length ? (
                      <Choice
                        label="Channel"
                        className="w-full"
                        value={v.channel}
                        onChange={(channel) => put({ channel })}
                        list={rooms(kind).map((c) => ({
                          value: c.id,
                          label: c.name,
                          icon: kind === 13 ? <Radio size={18} /> : <Volume2 size={18} />,
                        }))}
                      />
                    ) : (
                      <p className="text-sm">This server has no voice channel.</p>
                    )}
                  </Row>
                )
              )}
            </>
          )}
          {step === 1 && (
            <>
              <Row label="Event Topic" must>
                <Input
                  autoFocus
                  aria-label="Event Topic"
                  maxLength={100}
                  placeholder="What's your event?"
                  value={v.name}
                  onChange={(x) => put({ name: x.target.value })}
                />
              </Row>
              <When
                name="Start"
                value={v.start}
                onChange={(start) =>
                  put({
                    start,
                    repeat: Math.min(v.repeat, repeats(start).length - 1),
                    end: local(Date.parse(start) + Date.parse(v.end) - Date.parse(v.start)),
                  })
                }
              />
              {v.place === "else" && (
                <When name="End" value={v.end} onChange={(end) => put({ end })} />
              )}
              <Row label="Event Frequency" must>
                <Choice
                  label="Event Frequency"
                  className="w-full"
                  value={String(v.repeat)}
                  onChange={(x) => put({ repeat: Number(x) })}
                  list={[
                    ...(v.repeat < 0 ? [{ value: "-1", label: "Repeat as before" }] : []),
                    ...often.map((x, i) => ({ value: String(i), label: x.label })),
                  ]}
                />
              </Row>
              <Row label="Description">
                <Textarea
                  aria-label="Description"
                  maxLength={1000}
                  rows={4}
                  placeholder="Tell people a little more about your event. Markdown, new lines, and links are supported."
                  value={v.description}
                  onChange={(x) => put({ description: x.target.value })}
                />
              </Row>
              <Cover value={v.image} onChange={(image) => put({ image })} />
            </>
          )}
          {step === 2 && (
            <>
              <Look
                day={eventDay(new Date(v.start).toISOString())}
                live={e?.status === 2}
                name={v.name}
                about={v.description}
                image={v.image || (e?.image ? `/cdn/guild-events/${e.id}/${e.image}.png` : "")}
                repeat={v.repeat < 0 ? "Repeats as before" : v.repeat ? often[v.repeat]!.label : ""}
                out={v.place === "else"}
                place={
                  v.place === "else" ? v.location : g.channels.find((c) => c.id === v.channel)?.name
                }
                creator={s.view!.me}
                count={e?.user_count ?? 0}
              />
              <div className="text-center">
                <h2 className="text-2xl!">Here's a preview of your event.</h2>
                <p className="mt-2 text-muted-foreground">
                  This event will auto start when it's time.
                </p>
              </div>
            </>
          )}
        </div>
        <footer className="px-4! pt-6! pb-4!">
          {step > 0 && (
            <Button
              type="button"
              variant="ghost"
              className="flex-none!"
              onClick={() => setStep(step - 1)}
            >
              Back
            </Button>
          )}
          <span />
          <Button type="button" variant="secondary" className="max-w-28" onClick={closeModal}>
            Cancel
          </Button>
          <Button type="submit" className="max-w-32" disabled={!ready || busy}>
            {step < 2 ? "Next" : e ? "Save Event" : "Create Event"}
          </Button>
        </footer>
      </form>
    </Dialog>
  );
}

export const showEvents = (id: string) => openModal(<Events id={id} />);
function Events({ id }: { id: string }) {
  const s = useStore();
  const g = s.view?.guilds.find((x) => x.id === id);
  const [list] = useLoad<any[]>(
    `/guilds/${id}/scheduled-events?with_user_count=true`,
    /^GUILD_SCHEDULED_EVENT/,
    [],
  );
  if (!g) {
    return null;
  }
  const roles = can(g.permissions, P.MANAGE_ROLES);
  return (
    <Dialog label="Events" className="wide min-h-[min(400px,80dvh)]">
      <header className="px-6! py-4!">
        <CalendarDays size={24} className="text-muted-foreground" />
        <h2 className="text-base!">
          {list?.length ? `${list.length} ${list.length === 1 ? "Event" : "Events"}` : "Events"}
        </h2>
        {(can(g.permissions, P.CREATE_EVENTS) || can(g.permissions, P.MANAGE_EVENTS)) && (
          <>
            <i className="mx-2 h-4 w-px bg-border" />
            <Button size="sm" className="h-8" onClick={() => editEvent(g)}>
              Create Event
            </Button>
          </>
        )}
        <span className="space" />
        <CloseButton />
      </header>
      {list && !list.length ? (
        <div className="grid flex-1 content-center justify-items-center gap-2 px-6 pt-4 pb-20 text-center">
          <h2 className="text-2xl!">There are no upcoming events.</h2>
          <p className="text-sm">
            Schedule an event for any planned activity in your server.
            {roles && (
              <>
                <br />
                You can give other people permission to create events in{" "}
                <button
                  className="font-semibold text-[#5197ed] hover:underline"
                  onClick={() => openModal(<GuildSettings id={id} start="Roles" />)}
                >
                  Server Settings &gt; Roles
                </button>
                .
              </>
            )}
          </p>
        </div>
      ) : (
        <div className="fields">
          {list?.map((e) => (
            <EventCard key={e.id} e={e} g={g} />
          ))}
        </div>
      )}
    </Dialog>
  );
}
function EventCard({ e, g }: { e: any; g: Guild }) {
  const s = useStore();
  const path = `/guilds/${g.id}/scheduled-events/${e.id}`;
  const [users] = useLoad<any[]>(`${path}/users?limit=100`, /^GUILD_SCHEDULED_EVENT_USER/, []);
  const on = !!users?.some((u) => u.user.id === s.me);
  const mine = can(g.permissions, P.MANAGE_EVENTS) || e.creator_id === s.me;
  const move = (status: number) => () => as("PATCH", path, { status });
  const menu: MenuItem[] = [
    ...(mine
      ? [
          e.status === 1
            ? { label: "Start Event", icon: <CalendarDays size={18} />, onClick: move(2) }
            : { label: "End Event", icon: <LogOut size={18} />, onClick: move(3) },
          { label: "Edit Event", icon: <Pencil size={18} />, onClick: () => editEvent(g, e) },
          ...(e.status === 1
            ? [
                {
                  label: "Cancel Event",
                  icon: <Trash2 size={18} />,
                  danger: true,
                  onClick: () =>
                    confirm(
                      "Cancel Event",
                      `Do you want to cancel ${e.name}? You cannot undo this.`,
                      "Cancel Event",
                      () => as("DELETE", path),
                    ),
                },
              ]
            : []),
          "-" as const,
        ]
      : []),
    { label: "Copy Event ID", icon: <IdCard size={18} />, onClick: () => copy(e.id) },
  ];
  return (
    <Look
      day={eventDay(e.scheduled_start_time)}
      live={e.status === 2}
      name={e.name}
      about={e.description}
      image={e.image ? `/cdn/guild-events/${e.id}/${e.image}.png` : ""}
      repeat={
        e.recurrence_rule
          ? (repeats(e.scheduled_start_time)[repeatOf(e.scheduled_start_time, e.recurrence_rule)]
              ?.label ?? "Repeats")
          : ""
      }
      out={!e.channel_id}
      place={
        e.channel_id
          ? g.channels.find((c) => c.id === e.channel_id)?.name
          : e.entity_metadata?.location
      }
      creator={s.server?.users.find((u) => u.id === e.creator_id)}
      count={users?.length ?? e.user_count ?? 0}
    >
      <Button
        size="icon-sm"
        variant="secondary"
        aria-label={`More for ${e.name}`}
        onClick={(x) => openMenu(x, menu)}
      >
        <MoreHorizontal size={18} />
      </Button>
      <Button size="sm" variant="secondary" onClick={() => void share(g, e).catch(() => {})}>
        <Upload size={18} /> Share
      </Button>
      <Button
        size="sm"
        variant={on ? "success" : "secondary"}
        aria-pressed={on}
        onClick={() =>
          void control("event/interest", { user_id: s.me, event_id: e.id, on: !on }).catch(() => {})
        }
      >
        {on ? <Check size={18} /> : <Bell size={18} />} Interested
      </Button>
    </Look>
  );
}
