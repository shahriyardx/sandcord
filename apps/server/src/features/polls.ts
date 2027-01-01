// Polls.
import { P } from "../permissions.ts";
import { idOf, json, type Kit, limitOf, type Router } from "../rest.ts";
import { ApiError, type ID, type Message, type Poll } from "../types.ts";
import * as wire from "../wire.ts";
import { int, invalidForm, str, type World } from "../world.ts";

type Fields = Record<string, any>;

/** Checks the poll of a new message. */
export function newPoll(b: Fields): Poll {
  if (!b?.question?.text) {
    throw invalidForm(
      "poll.question",
      "POLL_MEDIA_CONTENT_MISSING",
      "Poll media must include text, an attachment, an emoji or a sticker id",
    );
  }
  const text = str(b.question.text, "poll.question.text", 1, 300);
  if (!Array.isArray(b.answers) || !b.answers.length || b.answers.length > 10) {
    throw invalidForm(
      "poll.answers",
      "BASE_TYPE_BAD_LENGTH",
      "Must be between 1 and 10 in length.",
    );
  }
  const answers = b.answers.map((a: Fields, i: number) => {
    const m = a?.poll_media ?? {};
    const e = m.emoji;
    if (String(m.text ?? "").length > 55) {
      throw invalidForm(
        `proto_data.poll.answers.${i}`,
        "POLL_ANSWER_TEXT_INVALID_LENGTH",
        "Poll answer text cannot exceed 55 characters",
      );
    }
    return {
      answer_id: i + 1,
      poll_media: {
        text: str(m.text, `poll.answers.${i}.poll_media.text`, 1, 55),
        ...(e?.id || e?.name
          ? {
              emoji: {
                id: e.id ? String(e.id) : null,
                name: e.name ?? null,
                ...(e.animated ? { animated: true } : {}),
              },
            }
          : {}),
      },
    };
  });
  const hours = b.duration == null ? 24 : int(b.duration, "poll.duration", 1, 768, "int32");
  return {
    question: { text },
    answers,
    expiry: new Date(Date.now() + hours * 3600_000).toISOString(),
    allow_multiselect: b.allow_multiselect === true,
    layout_type: 1,
    finalized: false,
    votes: {},
  };
}

const pollOf = (m: Message) => {
  if (!m.poll) {
    throw new ApiError(400, 520000, "Cannot find a poll on this message");
  }
  return m.poll;
};
const emit = (w: World, on: boolean, m: Message, user_id: ID, answer_id: number) => {
  const guild_id = w.channels.get(m.channel_id)!.guild_id;
  w.emit({
    t: on ? "MESSAGE_POLL_VOTE_ADD" : "MESSAGE_POLL_VOTE_REMOVE",
    guild_id,
    channel_id: m.channel_id,
    d: {
      user_id,
      channel_id: m.channel_id,
      message_id: m.id,
      ...(guild_id ? { guild_id } : {}),
      answer_id,
    },
  });
};

/** Sets the full vote of one person. Bots cannot vote. */
export function vote(w: World, user: ID, channelId: ID, messageId: ID, input: unknown): void {
  w.channel(user, channelId, P.READ_MESSAGE_HISTORY);
  const m = w.message(channelId, messageId, user);
  const poll = pollOf(m);
  if (w.users.get(user)?.bot) {
    throw new ApiError(403, 20001, "Bots cannot use this endpoint");
  }
  if (poll.finalized) {
    throw new ApiError(400, 520001, "Poll expired");
  }
  const ids = [...new Set(Array.isArray(input) ? input.map(Number) : [])];
  if (
    ids.some((id) => !poll.answers.some((a) => a.answer_id === id)) ||
    (ids.length > 1 && !poll.allow_multiselect)
  ) {
    throw invalidForm(
      "answer_ids",
      "BASE_TYPE_CHOICES",
      "These answers are not possible in this poll.",
    );
  }
  const before = poll.answers
    .map((a) => a.answer_id)
    .filter((id) => poll.votes[id]?.includes(user));
  const votes = Object.fromEntries(
    poll.answers.map(({ answer_id: id }) => [
      id,
      [...(poll.votes[id] ?? []).filter((u) => u !== user), ...(ids.includes(id) ? [user] : [])],
    ]),
  );
  w.messages.set(m.id, { ...m, poll: { ...poll, votes } });
  for (const id of before) {
    if (!ids.includes(id)) {
      emit(w, false, m, user, id);
    }
  }
  for (const id of ids) {
    if (!before.includes(id)) {
      emit(w, true, m, user, id);
    }
  }
}

/** Ends a poll and writes the result into the channel. */
function end(w: World, m: Message): Message {
  const poll = { ...pollOf(m), finalized: true, expiry: new Date().toISOString() };
  const c = w.channels.get(m.channel_id)!;
  const done = w.saveEdit(c, { ...m, poll });
  const counts = poll.answers.map((a) => ({ a, n: poll.votes[a.answer_id]?.length ?? 0 }));
  const top = Math.max(...counts.map((x) => x.n));
  const best = counts.filter((x) => x.n === top);
  const win = top > 0 && best.length === 1 ? best[0]!.a : null;
  const fields: Record<string, unknown> = {
    poll_question_text: poll.question.text,
    victor_answer_votes: top,
    total_votes: new Set(Object.values(poll.votes).flat()).size,
    ...(win
      ? {
          victor_answer_id: win.answer_id,
          victor_answer_text: win.poll_media.text,
          victor_answer_emoji_id: win.poll_media.emoji?.id,
          victor_answer_emoji_name: win.poll_media.emoji?.name,
        }
      : {}),
  };
  w.post(c, m.author_id, {
    type: 46,
    reply_to: m.id,
    ...(m.webhook_id ? { webhook_id: m.webhook_id, webhook_author: m.webhook_author } : {}),
    embeds: [
      {
        type: "poll_result",
        fields: Object.entries(fields)
          .filter(([, v]) => v != null)
          .map(([name, v]) => ({ name, value: String(v), inline: false })),
      },
    ],
  });
  return done;
}
export function endPolls(w: World, now: number): void {
  for (const m of [...w.messages.values()]) {
    if (m.poll && !m.poll.finalized && Date.parse(m.poll.expiry) <= now) {
      end(w, m);
    }
  }
}

export function polls(r: Router, { world: w, me, self, show }: Kit): void {
  r.get("/channels/:channel/polls/:message/answers/:answer", (c) => {
    w.channel(me(c), c.req.param("channel"), P.READ_MESSAGE_HISTORY);
    const poll = pollOf(w.message(c.req.param("channel"), c.req.param("message"), me(c)));
    const after = BigInt(idOf(c, "after") ?? 0);
    const id = Number(c.req.param("answer"));
    return json({
      users: (poll.votes[id] ?? [])
        .filter((u) => BigInt(u) > after)
        .slice(0, limitOf(c, 100, 25))
        .map((u) => wire.user(w.users.get(u)!)),
    });
  });
  r.post("/channels/:channel/polls/:message/expire", (c) => {
    w.channel(me(c), c.req.param("channel"));
    const m = w.message(c.req.param("channel"), c.req.param("message"), me(c));
    if (!m.poll) {
      throw new ApiError(400, 520006, "Cannot expire a message that is not a poll");
    }
    const poll = pollOf(m);
    if (m.author_id !== self(c)) {
      throw new ApiError(403, 50005, "Cannot edit a message authored by another user");
    }
    if (poll.finalized) {
      throw new ApiError(400, 520001, "Poll expired");
    }
    // The answer still says that the votes are not final. The event after it says yes.
    const done = show(c, end(w, m));
    return json({
      ...done,
      poll: { ...done.poll, results: { ...done.poll.results, is_finalized: false } },
    });
  });
}
