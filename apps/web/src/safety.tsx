// Pages of the server settings that change how the server works: profile, engagement, boosts, access and safety.
import { Button } from "@/components/ui/button";
import { as, asBot, control, useLoad } from "./api.ts";
import { askBoost, boost, NEEDS } from "./boosts.tsx";
import { Choice, FilePick, options, Toggle } from "./controls.tsx";
import { Sparkle } from "./icons.tsx";
import { time } from "./markdown.tsx";
import { copy } from "./members.tsx";
import { Form } from "./settings.tsx";
import { type Guild, nameOf, toast, useStore } from "./store.ts";
import { Avatar, ask, CloseButton, Dialog, GuildIcon, Tag } from "./ui.tsx";

const quiet = (p: Promise<unknown>) => {
  p.catch(() => {});
};
const texts = (g: Guild): [string, string][] =>
  g.channels.filter((c) => c.type === 0 || c.type === 5).map((c) => [c.id, `#${c.name}`]);
/** When Discord made this ID, in milliseconds. */
export const born = (id: string) => Number(BigInt(id) >> 22n) + 1420070400000;
const SWITCHES = [
  "COMMUNITY",
  "INVITES_DISABLED",
  "DISCOVERABLE",
  "RAID_ALERTS_DISABLED",
  "PRUNE_REQUIRES_ADMIN",
];
/** Turns one feature of the server on or off. */
export const flip = (g: Guild, name: string, more = {}) =>
  as("PATCH", `/guilds/${g.id}`, {
    ...more,
    features: SWITCHES.filter((x) => (x === name) !== g.features.includes(x)),
  });

export function Profile({ g }: { g: Guild }) {
  const s = useStore();
  const online = g.members.filter((m) => m.status !== "offline").length;
  return (
    <div className="twin">
      <div>
        <p>This is how your server looks in invite links.</p>
        <Form
          fields={[
            { name: "name", label: "Name", value: g.name, required: true, max: 100 },
            {
              name: "icon",
              label: "Icon",
              type: "file",
              hint: "Use a picture of 512×512 or more.",
            },
            {
              name: "description",
              label: "Description",
              type: "textarea",
              value: g.description ?? "",
              max: 300,
              placeholder: "Tell the world a bit about this server.",
            },
            ...(g.owner_id === s.me || s.power
              ? [
                  {
                    name: "owner_id",
                    label: "Owner",
                    type: "select" as const,
                    value: g.owner_id,
                    options: g.members
                      .filter((m) => !m.user.bot)
                      .map((m): [string, string] => [m.user.id, m.user.username]),
                  },
                ]
              : []),
          ]}
          save={({ description, ...v }) =>
            as("PATCH", `/guilds/${g.id}`, {
              ...v,
              ...(description !== undefined ? { description: description || null } : {}),
            })
          }
        />
        {(
          [
            ["banner", "Server Banner", "BANNER", "level 2"],
            ["splash", "Invite Background", "INVITE_SPLASH", "level 1"],
          ] as const
        ).map(([key, label, perk, level]) => (
          <div key={key} className="field mb-5">
            <b>{label}</b>
            {g.features.includes(perk) ? (
              <>
                <FilePick
                  label={label}
                  value=""
                  onChange={(v) => {
                    if (v) {
                      quiet(as("PATCH", `/guilds/${g.id}`, { [key]: v }));
                    }
                  }}
                />
                {g[key] && (
                  <Button
                    variant="secondary"
                    size="sm"
                    className="justify-self-start text-destructive"
                    onClick={() => quiet(as("PATCH", `/guilds/${g.id}`, { [key]: null }))}
                  >
                    Remove
                  </Button>
                )}
              </>
            ) : (
              <small>This needs boost {level}. Give boosts in Boost Perks.</small>
            )}
          </div>
        ))}
        {g.icon && (
          <Button
            variant="secondary"
            className="text-destructive"
            onClick={() => quiet(as("PATCH", `/guilds/${g.id}`, { icon: null }))}
          >
            Remove Icon
          </Button>
        )}
      </div>
      <aside className="calling">
        <i
          style={
            g.banner
              ? { background: `url(/cdn/banners/${g.id}/${g.banner}.png) center / cover` }
              : undefined
          }
        />
        <div className="crest">
          <GuildIcon guild={g} size={64} />
        </div>
        <b>{g.name}</b>
        <small>
          <span className="on" /> {online} Online <span /> {g.members.length} Members
        </small>
        <small>
          Est. {new Date(born(g.id)).toLocaleDateString("en", { month: "short", year: "numeric" })}
        </small>
        {g.description && <p>{g.description}</p>}
      </aside>
    </div>
  );
}

// The server saves "do not send", and the page shows "send".
const NOTICES: [number, string][] = [
  [1, "Send a random welcome message when someone joins this server."],
  [8, "Prompt members to reply to welcome messages with a sticker."],
  [2, "Send a message when someone boosts this server."],
  [4, "Send helpful tips for server setup."],
];
export function Engagement({ g }: { g: Guild }) {
  const path = `/guilds/${g.id}`;
  const [widget] = useLoad<any>(`${path}/widget`, /^GUILD_UPDATE/);
  return (
    <>
      <p>Manage settings that help keep your server active.</p>
      <fieldset>
        <legend>System Messages</legend>
        {NOTICES.map(([bit, label]) => (
          <Toggle
            key={bit}
            on={!(g.system_channel_flags & bit)}
            onChange={() =>
              quiet(as("PATCH", path, { system_channel_flags: g.system_channel_flags ^ bit }))
            }
          >
            {label}
          </Toggle>
        ))}
        <div className="field">
          <b>System Messages Channel</b>
          <Choice
            label="System Messages Channel"
            value={g.system_channel_id ?? ""}
            onChange={(v) => quiet(as("PATCH", path, { system_channel_id: v || null }))}
            list={options([["", "No System Messages"], ...texts(g)])}
          />
        </div>
      </fieldset>
      <fieldset>
        <legend>Default Notification Settings</legend>
        <div className="field">
          <Choice
            label="Default notifications"
            value={String(g.default_message_notifications)}
            onChange={(v) => quiet(as("PATCH", path, { default_message_notifications: Number(v) }))}
            list={options([
              ["0", "All Messages"],
              ["1", "Only @mentions"],
            ])}
          />
          <small>For members who did not choose their own setting.</small>
        </div>
      </fieldset>
      <fieldset>
        <legend>Inactive Channel</legend>
        <div className="field">
          <b>Channel</b>
          <Choice
            label="Inactive channel"
            value={g.afk_channel_id ?? ""}
            onChange={(v) => quiet(as("PATCH", path, { afk_channel_id: v || null }))}
            list={options([
              ["", "No Inactive Channel"],
              ...g.channels
                .filter((c) => c.type === 2)
                .map((c): [string, string] => [c.id, c.name]),
            ])}
          />
        </div>
        <div className="field">
          <b>Inactive Timeout</b>
          <Choice
            label="Inactive timeout"
            value={String(g.afk_timeout)}
            onChange={(v) => quiet(as("PATCH", path, { afk_timeout: Number(v) }))}
            list={options([
              ["60", "1 minute"],
              ["300", "5 minutes"],
              ["900", "15 minutes"],
              ["1800", "30 minutes"],
              ["3600", "1 hour"],
            ])}
          />
          <small>
            Bots can read this. sandcord does not move people by itself, because nobody here is
            really away.
          </small>
        </div>
      </fieldset>
      <fieldset>
        <legend>Server Widget</legend>
        <Toggle
          on={!!widget?.enabled}
          onChange={() => quiet(as("PATCH", `${path}/widget`, { enabled: !widget?.enabled }))}
        >
          Enable Server Widget
          <small>Everyone can read a small card about this server. No login is needed.</small>
        </Toggle>
        <div className="field">
          <b>Invite Channel</b>
          <Choice
            label="Invite channel"
            value={widget?.channel_id ?? ""}
            onChange={(v) => quiet(as("PATCH", `${path}/widget`, { channel_id: v || null }))}
            list={options([["", "No Invite"], ...texts(g)])}
          />
        </div>
        {widget?.enabled && (
          <Button
            variant="secondary"
            size="sm"
            onClick={() => copy(`${location.origin}/api/v10/guilds/${g.id}/widget.json`)}
          >
            Copy address
          </Button>
        )}
      </fieldset>
    </>
  );
}

export function ServerTag({ g }: { g: Guild }) {
  const on = g.members.filter((m) => m.user.primary_guild?.identity_guild_id === g.id);
  const tag = g.tag;
  return (
    <>
      <p>
        A tag is 2 to 4 letters. Members can wear it after their name. A bot sees it as
        user.primary_guild.
      </p>
      <Form
        key={tag}
        fields={[
          {
            name: "text",
            label: "Tag",
            max: 4,
            value: tag ?? "",
            placeholder: "ACE",
            hint: "Leave it empty and save to take the tag away.",
          },
        ]}
        save={({ text }) => control("tag", { guild_id: g.id, text: text || null })}
      />
      {g.features.includes("GUILD_TAGS") && (
        <Button
          className="mb-4"
          onClick={() =>
            ask(
              "Someone wears the tag",
              [
                {
                  name: "user",
                  label: "Who",
                  type: "select",
                  value: g.members.find((m) => !m.user.bot)?.user.id,
                  options: g.members
                    .filter((m) => !m.user.bot)
                    .map((m) => [m.user.id, nameOf(m.user, g)]),
                },
              ],
              "Wear",
              (v) => control("wear-tag", { user_id: v.user, guild_id: g.id }),
            )
          }
        >
          Someone wears it…
        </Button>
      )}
      <div className="people">
        {on.map((m) => (
          <div key={m.user.id} className="person">
            <Avatar user={m.user} />
            <span>
              <b>{nameOf(m.user, g)}</b>
              <Tag user={m.user} />
            </span>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => control("wear-tag", { user_id: m.user.id, guild_id: null })}
            >
              Take off
            </Button>
          </div>
        ))}
      </div>
    </>
  );
}
export function Boosts({ g }: { g: Guild }) {
  const fans = g.members.filter((m) => m.premium_since);
  const next = NEEDS[g.premium_tier + 1];
  return (
    <>
      <p>Boosts cost money on Discord. Here they are free, so you can test what your bot does.</p>
      <div className="card">
        <div className="row">
          <Sparkle size={24} color="#f47fff" />
          <h2>{g.premium_tier ? `Level ${g.premium_tier}` : "No level yet"}</h2>
          <span className="space" />
          <b>
            {g.premium_subscription_count} {g.premium_subscription_count === 1 ? "Boost" : "Boosts"}
          </b>
        </div>
        <progress
          max={next ?? 14}
          value={g.premium_subscription_count}
          aria-label="Boosts to the next level"
        />
        <p>
          {next
            ? `${next - g.premium_subscription_count} more for level ${g.premium_tier + 1}.`
            : "This is the highest level."}
        </p>
      </div>
      <Button className="my-4" onClick={() => askBoost(g, null)}>
        Someone boosts…
      </Button>
      <Toggle
        on={g.premium_progress_bar_enabled}
        onChange={() =>
          quiet(
            as("PATCH", `/guilds/${g.id}`, {
              premium_progress_bar_enabled: !g.premium_progress_bar_enabled,
            }),
          )
        }
      >
        Show Boost Progress Bar<small>Bots see it as premium_progress_bar_enabled.</small>
      </Toggle>
      <div className="people">
        {fans.map((m) => (
          <div key={m.user.id} className="person">
            <Avatar user={m.user} />
            <span>
              <b>{nameOf(m.user, g)}</b>
              <small>boosts since {time(Date.parse(m.premium_since!), "D")}</small>
            </span>
            <Button variant="secondary" size="sm" onClick={() => boost(g, m.user.id, 0)}>
              Stop
            </Button>
          </div>
        ))}
      </div>
    </>
  );
}

export function Access({ g }: { g: Guild }) {
  const path = `/guilds/${g.id}/member-verification`;
  const [rules, again] = useLoad<any>(path, /^GUILD_UPDATE/);
  const waiting = g.members.filter((m) => m.pending);
  if (!rules) {
    return <p>Loading…</p>;
  }
  const save = (b: object) => as("PATCH", path, b).then(again);
  const list: string[] = rules.form_fields[0]?.values ?? [];
  return (
    <>
      <fieldset>
        <Toggle
          on={g.nsfw_level === 3}
          onChange={() =>
            quiet(as("PATCH", `/guilds/${g.id}`, { nsfw_level: g.nsfw_level === 3 ? 0 : 3 }))
          }
        >
          Age-Restricted Server<small>Bots see it as nsfw_level 3.</small>
        </Toggle>
      </fieldset>
      <fieldset>
        <Toggle on={rules.enabled} onChange={() => quiet(save({ enabled: !rules.enabled }))}>
          Server Rules
          <small>
            Members must agree to the rules before they can write. A bot sees “pending” until then.
          </small>
        </Toggle>
        <Form
          fields={[
            {
              name: "rules",
              label: "Rules",
              type: "textarea",
              value: list.join("\n"),
              hint: "One rule on each line. 16 or fewer.",
              placeholder: "Be civil and respectful",
            },
          ]}
          save={({ rules: text }) => {
            const values = String(text)
              .split("\n")
              .map((x) => x.trim())
              .filter(Boolean);
            return save({
              form_fields: values.length
                ? [
                    {
                      field_type: "TERMS",
                      label: "Read and agree to the server rules",
                      required: true,
                      values,
                    },
                  ]
                : [],
            });
          }}
        />
      </fieldset>
      {waiting.length > 0 && (
        <fieldset>
          <legend>Have not agreed yet — {waiting.length}</legend>
          <div className="people">
            {waiting.map((m) => (
              <div key={m.user.id} className="person">
                <Avatar user={m.user} />
                <span>
                  <b>{nameOf(m.user, g)}</b>
                </span>
                <Button variant="secondary" size="sm" onClick={() => agree(g, m.user.id)}>
                  Agrees to the rules
                </Button>
              </div>
            ))}
          </div>
        </fieldset>
      )}
    </>
  );
}
/** The person says yes to the rules of the server. */
export const agree = (g: Guild, user_id: string) =>
  asBot(user_id, "PUT", `/guilds/${g.id}/requests/@me`, {}).catch((e) => toast(e.message, true));

const paused = (x?: string | null) => !!x && Date.parse(x) > Date.now();
const Pause = ({
  g,
  name,
  children,
}: {
  g: Guild;
  name: "invites_disabled_until" | "dms_disabled_until";
  children: string;
}) => {
  const on = paused(g.incidents_data?.[name]);
  return (
    <Toggle
      on={on}
      onChange={() =>
        quiet(
          as("PUT", `/guilds/${g.id}/incident-actions`, {
            [name]: on ? null : new Date(Date.now() + 3600_000).toISOString(),
          }),
        )
      }
    >
      {children}
    </Toggle>
  );
};
export const PauseInvites = ({ g }: { g: Guild }) => (
  <fieldset>
    <legend>Pause Invites</legend>
    <Toggle
      on={g.features.includes("INVITES_DISABLED")}
      onChange={() => quiet(flip(g, "INVITES_DISABLED"))}
    >
      Pause all invites
    </Toggle>
    <Pause g={g} name="invites_disabled_until">
      Pause invites for one hour
    </Pause>
  </fieldset>
);

/** "Security Actions" in the menu of the server: stop invites and private messages in a hurry. */
export function SecurityActions({ id }: { id: string }) {
  const g = useStore().view?.guilds.find((x) => x.id === id);
  if (!g) {
    return null;
  }
  return (
    <Dialog label="Security Actions">
      <header>
        <h2>Security Actions</h2>
        <CloseButton />
      </header>
      <div className="fields full">
        <p>
          For a raid, or too much spam. Bots see it in the server data as incidents_data and in the
          features.
        </p>
        <PauseInvites g={g} />
        <fieldset>
          <legend>Direct Messages</legend>
          <Pause g={g} name="dms_disabled_until">
            Stop private messages between members for one hour
          </Pause>
        </fieldset>
      </div>
    </Dialog>
  );
}

export function Safety({ g }: { g: Guild }) {
  const s = useStore();
  const path = `/guilds/${g.id}`;
  const change = (key: string) => (v: string) => quiet(as("PATCH", path, { [key]: Number(v) }));
  return (
    <>
      <fieldset>
        <legend>Verification Level</legend>
        <div className="field">
          <Choice
            label="Verification level"
            value={String(g.verification_level)}
            onChange={change("verification_level")}
            list={options([
              ["0", "None: no limits"],
              ["1", "Low: a verified email"],
              ["2", "Medium: on Discord for 5 minutes"],
              ["3", "High: in this server for 10 minutes"],
              ["4", "Highest: a verified phone"],
            ])}
          />
          <small>
            Bots can read this. sandcord does not stop anyone, because nobody here has an email or a
            phone.
          </small>
        </div>
      </fieldset>
      {(g.owner_id === s.me || s.power) && (
        <fieldset>
          <Toggle
            on={g.mfa_level === 1}
            onChange={() => quiet(as("POST", `${path}/mfa`, { level: g.mfa_level ? 0 : 1 }))}
          >
            Require 2FA for moderator actions
            <small>Only the owner can change this. Bots see it as mfa_level.</small>
          </Toggle>
        </fieldset>
      )}
      {(g.owner_id === s.me || s.power) && (
        <fieldset>
          <Toggle
            on={g.features.includes("PRUNE_REQUIRES_ADMIN")}
            onChange={() => quiet(flip(g, "PRUNE_REQUIRES_ADMIN"))}
          >
            Restrict member prune to admins
            <small>Only administrators and the owner can prune then.</small>
          </Toggle>
        </fieldset>
      )}
      <fieldset>
        <legend>Sensitive content filters</legend>
        <div className="field">
          <Choice
            label="Sensitive content filters"
            value={String(g.explicit_content_filter)}
            onChange={change("explicit_content_filter")}
            list={options([
              ["0", "Do not filter"],
              ["1", "Filter messages from members with no roles"],
              ["2", "Filter messages from all members"],
            ])}
          />
        </div>
      </fieldset>
      <fieldset>
        <legend>Activity Alerts</legend>
        <Toggle
          on={!g.features.includes("RAID_ALERTS_DISABLED")}
          onChange={() => quiet(flip(g, "RAID_ALERTS_DISABLED"))}
        >
          Tell moderators about strange activity
        </Toggle>
        <div className="field">
          <b>Safety Notifications Channel</b>
          <Choice
            label="Safety Notifications Channel"
            value={g.safety_alerts_channel_id ?? ""}
            onChange={(v) => quiet(as("PATCH", path, { safety_alerts_channel_id: v || null }))}
            list={options([["", "None"], ...texts(g)])}
          />
        </div>
      </fieldset>
      <fieldset>
        <legend>Direct Messages</legend>
        <Pause g={g} name="dms_disabled_until">
          Stop private messages between members for one hour
        </Pause>
      </fieldset>
    </>
  );
}

/** Shown in place of the message box, until the person agrees to the rules. */
export function RulesGate({ g }: { g: Guild }) {
  const s = useStore();
  const [rules] = useLoad<any>(`/guilds/${g.id}/member-verification`);
  const list: string[] = rules?.form_fields[0]?.values ?? [];
  return (
    <div className="composer off row">
      <span>You must agree to the server rules before you can talk.</span>
      <span className="space" />
      <Button
        size="sm"
        onClick={() =>
          ask(
            "Server Rules",
            [],
            "I agree",
            () => agree(g, s.me!),
            false,
            list.length ? (
              <ol className="list-decimal space-y-2 pl-5">
                {list.map((x, i) => (
                  <li key={i}>{x}</li>
                ))}
              </ol>
            ) : (
              "This server has no written rules."
            ),
          )
        }
      >
        Read the Rules
      </Button>
    </div>
  );
}
