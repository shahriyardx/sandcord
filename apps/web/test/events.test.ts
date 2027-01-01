import { expect, test } from "bun:test";
import { clocks, eventBody, eventDay, repeatOf, repeats } from "../src/events.tsx";

test("how often an event can repeat follows its first day, as in Discord", () => {
  const list = repeats("2027-01-14T18:00"); // The second Thursday of January.
  expect(list.map((x) => x.label)).toEqual([
    "Does not repeat",
    "Weekly on Thursday",
    "Every other Thursday",
    "Monthly on the second Thursday",
    "Annually on January 14",
    "Every weekday (Monday to Friday)",
  ]);
  expect(list[0]!.rule).toBeNull();
  expect(list[1]!.rule).toMatchObject({ frequency: 2, interval: 1, by_weekday: [3] });
  expect(list[2]!.rule).toMatchObject({ frequency: 2, interval: 2, by_weekday: [3] });
  expect(list[3]!.rule).toMatchObject({ frequency: 1, by_n_weekday: [{ n: 2, day: 3 }] });
  expect(list[4]!.rule).toMatchObject({ frequency: 0, by_month: [1], by_month_day: [14] });
  expect(list[5]!.rule).toMatchObject({ frequency: 3, by_weekday: [0, 1, 2, 3, 4] });
  // An event that starts at the weekend cannot repeat on each weekday.
  expect(repeats("2027-01-16T18:00").at(-1)!.label).toBe("Annually on January 16");
});
test("the place decides what goes to the server", () => {
  const v = {
    place: "voice",
    channel: "5",
    location: "",
    name: "Quiz",
    start: "2027-01-14T18:00",
    end: "2027-01-14T20:00",
    repeat: 0,
    description: "",
    image: "",
  } as const;
  expect(eventBody(v)).toMatchObject({
    entity_type: 2,
    channel_id: "5",
    scheduled_end_time: null,
    recurrence_rule: null,
    description: null,
    privacy_level: 2,
  });
  expect(eventBody({ ...v, place: "stage" }).entity_type).toBe(1);
  const out = eventBody({ ...v, place: "else", location: "Park", repeat: 1 });
  expect(out).toMatchObject({
    entity_type: 3,
    channel_id: null,
    entity_metadata: { location: "Park" },
    scheduled_end_time: new Date(v.end).toISOString(),
    recurrence_rule: { frequency: 2 },
  });
  expect("image" in out).toBe(false);
});
test("the day of an event is short when it is near", () => {
  const now = new Date("2027-01-14T10:00").getTime();
  const at = (x: string) => eventDay(new Date(x).toISOString(), now);
  expect([
    at("2027-01-14T19:00"),
    at("2027-01-15T07:30"),
    at("2027-01-22T19:00"),
    at("2027-02-01T19:00"),
  ]).toEqual([
    "Today at 7:00 PM",
    "Tomorrow at 7:30 AM",
    "Fri Jan 22nd · 7:00 PM",
    "Mon Feb 1st · 7:00 PM",
  ]);
});
test("the clock has half hours, and keeps another time that the event has already", () => {
  expect(clocks("07:00").length).toBe(48);
  expect(clocks("07:00")[14]).toEqual({ value: "07:00", label: "7:00 AM" });
  expect(
    clocks("07:10")
      .map((x) => x.value)
      .slice(14, 17),
  ).toEqual(["07:00", "07:10", "07:30"]);
});
test("the rule has the days of the world clock, as Discord wants, and the text has the days of the person", () => {
  const old = process.env.TZ;
  try {
    process.env.TZ = "Asia/Dhaka"; // Friday 02:00 here is Thursday 20:00 on the world clock.
    const list = repeats("2027-01-15T02:00");
    expect([list[1]!.label, list[1]!.rule]).toMatchObject([
      "Weekly on Friday",
      { by_weekday: [3] },
    ]);
    expect(list[3]!).toMatchObject({
      label: "Monthly on the third Friday",
      rule: { by_n_weekday: [{ n: 2, day: 3 }] },
    });
    expect(list.at(-1)!.rule).toMatchObject({ by_weekday: [6, 0, 1, 2, 3] });
  } finally {
    process.env.TZ = old;
  }
});
test("the rule of an event gives its choice in the list back", () => {
  const start = "2027-01-14T18:00";
  repeats(start).forEach((x, i) =>
    expect(repeatOf(start, x.rule && { ...x.rule, end: null, count: null })).toBe(i),
  );
  expect(repeatOf(start, { frequency: 2, interval: 1, by_weekday: [0] })).toBe(-1);
});
