import test from "node:test";
import assert from "node:assert/strict";
import {
  normalizeBaseUrl,
  matchTeams,
  scoreboard,
  eventView,
  clipEventTitle,
  highlightTitle,
  visibleEvents,
  chronological,
  mediaUrl,
} from "../src/domain.js";

test("foul highlights use the fouler's shirt in saved and batch results", () => {
  const event = { eventId: 1, eventType: "foul", jerseyNumber: 8 };
  const victim = { eventId: 1, role: "fouled", detectedJerseyNo: 8 };
  const fouler = { eventId: 1, role: "fouler", detectedPlayerName: "Antony", detectedJerseyNo: 21 };
  const features = { flags: { fouler_name: true } };
  assert.equal(eventView(event, [victim, fouler], features).title, "Foul — #21 Antony");
  assert.equal(eventView(event, [victim], features).title, "Fouler unknown");
  assert.equal(eventView(event, [fouler], { flags: {} }).title, "Foul");
  assert.equal(clipEventTitle({ event: "foul", actors: [
    { role: "fouled", jersey_number: 8 },
    { role: "fouler", jersey_number: 20, player_name: "Diogo Dalot" },
  ] }), "Foul — #20 Diogo Dalot");
  assert.equal(highlightTitle({ url: "/clip", event_types: ["foul", "goal"] }, [
    { event: "foul", clip_url: "/other", actors: [{ role: "fouler", jersey_number: 4 }] },
    { event: "foul", clip_url: "/clip", actors: [{ role: "fouler", jersey_number: 21 }] },
    { event: "goal", clip_url: "/clip" },
  ]), "Foul — #21 · goal");
});

const teams = [
  {
    team_id: 1,
    team_name: "Atlético Madrid",
    short_code: "ATM",
    aliases: ["atleti"],
  },
  {
    team_id: 2,
    team_name: "Real Madrid",
    short_code: "RMA",
    aliases: ["real madrid cf"],
  },
  { team_id: 3, team_name: "Liverpool", short_code: "LIV", aliases: [] },
];
test("team search preserves accents, codes, aliases, compact spelling and other-kit exclusion", () => {
  for (const query of ["atletico", "ATM", "atleti", "atleticomadrid"])
    assert.equal(matchTeams(teams, query)[0].team_id, 1);
  assert.equal(matchTeams(teams, "realmadrid")[0].team_id, 2);
  assert.equal(matchTeams(teams, "", 2).length, 2);
  assert.deepEqual(matchTeams(teams, "ATM", 1), []);
});
test("server validation rejects credentials and paths, supports LAN and IPv6", () => {
  assert.equal(normalizeBaseUrl("192.168.1.20"), "http://192.168.1.20:8000");
  assert.equal(normalizeBaseUrl("http://[::1]:8000/"), "http://[::1]:8000");
  for (const value of [
    "http://x/api",
    "http://user:password@host",
    "http://host?x=1",
    "ftp://host",
    "http://host/#x",
    "",
  ])
    assert.throws(() => normalizeBaseUrl(value));
});
test("scoreboard counts clip goals instead of broadcast totals", () => {
  assert.deepEqual(
    scoreboard({
      teams: [
        { teamId: 2, teamName: "Away" },
        { teamId: 1, teamName: "Home" },
      ],
      play: [
        { teamId: 1, score: 3 },
        { teamId: 2, score: 1 },
      ],
      events: [{ eventId: 9, eventType: "goal", teamName: "Away" }],
      occurBy: [
        { eventId: 9, role: "assister", teamName: "Away" },
        { eventId: 9, role: "scorer", teamName: "Away" },
      ],
    }),
    [
      { team_name: "Home", score: 0 },
      { team_name: "Away", score: 1 },
    ],
  );
});
test("scorer is the primary occurrence; assister never replaces scorer", () => {
  const event = {
    eventId: 9,
    eventType: "goal",
    playerName: "Wrong last actor",
    jerseyNumber: 10,
  };
  const rows = [
    {
      eventId: 9,
      role: "scorer",
      detectedPlayerName: "Scorer",
      detectedJerseyNo: 7,
      teamName: "Home",
    },
    {
      eventId: 9,
      role: "assister",
      detectedPlayerName: "Assister",
      detectedJerseyNo: 10,
    },
  ];
  assert.equal(
    eventView(event, rows, { flags: {} }).title,
    "Home — #7 Scorer scored",
  );
});
test("events with no occurrences and missing identity remain visible without invented names", () => {
  assert.equal(
    eventView({ eventId: 1, eventType: "corner" }, [], { flags: {} }).title,
    "Corner",
  );
  assert.equal(
    eventView({ eventId: 1, eventType: "goal" }, [], { flags: {} }).title,
    "Scorer unavailable scored",
  );
});
test("pass names follow the server feature switch", () => {
  const event = { eventId: 1, eventType: "pass", teamName: "Home" };
  const rows = [
    { eventId: 1, role: "passer", detectedJerseyNo: 8 },
    { eventId: 1, role: "receiver", detectedJerseyNo: 10 },
  ];
  assert.equal(
    eventView(event, rows, { flags: { passer_name: true } }).title,
    "Home Pass: #8 → #10",
  );
  assert.equal(
    eventView(event, rows, { flags: { passer_name: false } }).title,
    "Home Pass",
  );
});
test("feature filtering retains every enabled event type", () => {
  const events = [
    "goal",
    "foul",
    "corner",
    "offside",
    "free_kick",
    "substitution",
    "pass",
    "red_card",
  ].map((eventType, eventId) => ({ eventType, eventId }));
  assert.equal(
    visibleEvents(
      { events },
      { visible_event_types: events.map((e) => e.eventType) },
    ).length,
    8,
  );
  assert.deepEqual(visibleEvents({ events }, { visible_event_types: [] }), []);
});
test("history sorts dates chronologically across months", () => {
  assert.deepEqual(
    chronological([
      { matchId: 1, matchDate: "2026-09-30" },
      { matchId: 2, matchDate: "2026-10-01" },
    ]).map((m) => m.matchId),
    [2, 1],
  );
});
test("media links use the selected backend and reject local filesystem paths", () => {
  assert.equal(
    mediaUrl("http://host:8000", "/static/test.jpg"),
    "http://host:8000/static/test.jpg",
  );
  assert.equal(mediaUrl("http://host:8000", "C:\\private\\x.mp4"), undefined);
});
