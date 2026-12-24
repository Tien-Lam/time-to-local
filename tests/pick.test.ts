import { expect, test } from "bun:test";
import { clockAt, pickedTimes, zoneDifference } from "../web/src/engine/pick";

const options = {
  sourceZone: "America/New_York",
  targetZone: "UTC",
  hourCycle: "24" as const,
  locale: "en-AU",
};
const instants = (civil: string, sourceZone = options.sourceZone) =>
  pickedTimes(civil, { ...options, sourceZone }).map(({ instant }) => instant);

test("a chosen time is one moment, none or two", () => {
  expect(instants("2026-07-01T09:00:00")).toEqual(["2026-07-01T13:00:00Z"]);
  expect(instants("2026-03-08T02:30:00")).toEqual([]);
  expect(instants("2026-11-01T01:30:00")).toEqual([
    "2026-11-01T05:30:00Z",
    "2026-11-01T06:30:00Z",
  ]);
  expect(instants("2026-07-01T09:00:00", "+05:45")).toEqual([
    "2026-07-01T03:15:00Z",
  ]);
});

test("the present clock drops seconds without rounding up", () => {
  expect(clockAt("2026-12-31T13:59:59.900Z", "Australia/Sydney")).toBe(
    "2027-01-01T00:59:00",
  );
});

test("the difference follows the date and names part hours", () => {
  const difference = (from: string, to: string, date: string) =>
    zoneDifference(from, to, `${date}T00:00:00Z`);
  expect(difference("Europe/London", "Australia/Adelaide", "2026-01-15")).toBe(
    "Adelaide is 10 hours 30 minutes ahead of London",
  );
  expect(difference("Europe/London", "Australia/Adelaide", "2026-07-15")).toBe(
    "Adelaide is 8 hours 30 minutes ahead of London",
  );
  expect(difference("Europe/Paris", "Europe/London", "2026-01-15")).toBe(
    "London is 1 hour behind Paris",
  );
  expect(difference("UTC", "Europe/London", "2026-01-15")).toBe(
    "London and UTC have the same time",
  );
  expect(difference("UTC", "UTC", "2026-01-15")).toBe(
    "Both timezones are the same",
  );
});
