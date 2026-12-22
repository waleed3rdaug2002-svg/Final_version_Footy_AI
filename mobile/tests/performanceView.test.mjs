import test from "node:test";
import assert from "node:assert/strict";
import { getHistoryRecords } from "../src/services/performance.js";
import {
  sheetSettings,
  performanceEnabled,
  selectRecord,
  performanceView,
  emptySelection,
  chartData,
} from "../src/services/performanceView.js";

const flags = {
  team_performance: true,
  player_performance: true,
  performance_search: true,
  performance_include_assisters: false,
  team_performance_chart: true,
  player_performance_chart: true,
  show_teams_initially: false,
  show_team_chart_initially: false,
  show_players_initially: false,
  show_player_chart_initially: false,
  player_team_filter: true,
  player_full_name_match: true,
};
const names = Object.keys(flags);
const team = (teamId, teamName) => ({ teamId, teamName });
const teams = [team(1, "France"), team(2, "Belgium")];
const single = {
  matchId: 12,
  matchDate: "2026-06-01",
  teams,
  events: [
    { eventId: 1, eventType: "goal" },
    { eventId: 2, eventType: "foul", playerName: "Wrong person" },
    { eventId: 3, eventType: "pass" },
  ],
  occurBy: [
    {
      eventId: 1,
      role: "scorer",
      teamName: "France",
      detectedPlayerName: "Ousmane Dembélé",
      detectedJerseyNo: 11,
      playerId: 2,
    },
    {
      eventId: 1,
      role: "assister",
      teamName: "France",
      detectedPlayerName: "Helper",
      playerId: 5,
    },
    {
      eventId: 2,
      role: "fouled",
      teamName: "France",
      detectedPlayerName: "Ousmane Dembélé",
      playerId: 2,
    },
    {
      eventId: 2,
      role: "fouler",
      teamName: "Belgium",
      detectedPlayerName: "Another player",
      playerId: 6,
    },
    { eventId: 3, role: "passer", detectedPlayerName: "Other" },
  ],
};
const batch = {
  matchId: 11,
  batchId: "clips",
  matchDate: "2026-01-10",
  teams: [team(3, "PSG"), team(4, "Marseille")],
  events: [
    { eventId: 4, eventType: "foul", sourceMatchId: "a" },
    { eventId: 5, eventType: "goal", sourceMatchId: "b" },
  ],
  occurBy: [
    {
      eventId: 4,
      role: "fouler",
      playerId: 9,
      teamName: "PSG",
      detectedPlayerName: "Ousmane Dembele",
      detectedJerseyNo: 10,
    },
    {
      eventId: 5,
      role: "scorer",
      playerId: 9,
      teamName: "PSG",
      detectedPlayerName: "Ousmane Dembele",
      detectedJerseyNo: 10,
    },
    {
      eventId: 5,
      role: "assister",
      playerId: 8,
      teamName: "PSG",
      detectedPlayerName: "Helper",
    },
  ],
};
const roster = [
  { name: "Ousmane Dembele", teamId: 7, team: "Dortmund" },
  { name: "Unrelated player", team: "Other" },
];
const data = getHistoryRecords([single, batch], true, true, true);
const sheet = sheetSettings(flags, "player");
const view = (patch, settings = sheet, records = data.players) =>
  performanceView(settings, records, roster, { ...emptySelection, ...patch });

test("all 4096 combinations of the 12 flags, including independent selected charts", () => {
  for (let mask = 0; mask < 4096; mask++) {
    const f = Object.fromEntries(names.map((k, i) => [k, !!(mask & (1 << i))]));
    assert.equal(performanceEnabled(f), !!(mask & 3));
    if (!performanceEnabled(f)) continue;
    for (const tab of ["team", "player"]) {
      const s = sheetSettings(f, tab);
      const player =
        f.player_performance && (!f.team_performance || tab === "player");
      const list = player ? data.players : data.teams;
      const visible = player
        ? f.show_players_initially
        : f.show_teams_initially;
      const chart = player
        ? f.player_performance_chart
        : f.team_performance_chart;
      const initial = player
        ? f.show_player_chart_initially
        : f.show_team_chart_initially;
      assert.equal(s.player, player);
      assert.equal(s.showAssists, player && f.performance_include_assisters);
      assert.equal(s.search, f.performance_search);
      assert.equal(
        s.matchByName,
        f.player_performance &&
          f.player_team_filter &&
          f.player_full_name_match,
      );
      const before = view({}, s, list);
      assert.equal(before.table, visible);
      assert.equal(before.graph, visible && chart && initial);
      const all = view({ showAll: true }, s, list);
      assert.equal(all.table, true);
      assert.equal(all.graph, chart && initial);
      const chosen = view(selectRecord(list[0], s.search), s, list);
      assert.equal(chosen.details, list[0]);
      assert.equal(chosen.graph, chart);
      assert.equal(chosen.table, false);
      assert.equal(chosen.teamFilter, player && f.player_team_filter);
    }
  }
});
test("automatic grouping, filter changes, search, dropdown, clear and empty roster team", () => {
  const selected = view({ query: " dEMBeLe " });
  assert.equal(selected.selected.name, "Ousmane Dembélé");
  assert.deepEqual(
    selected.teams.map((t) => t.team),
    ["France", "PSG", "Dortmund"],
  );
  assert.deepEqual(
    selected.details.matches.map((row) => [row.matchId, row.number]),
    [
      [12, 11],
      [11, 10],
    ],
  );
  assert.deepEqual([selected.details.goals, selected.details.fouls], [2, 1]);
  assert.equal(selected.link, null);
  const choice = selectRecord(selected.selected, true);
  const france = view({ ...choice, teamId: "1" }).details;
  assert.deepEqual(
    [france.matches.length, france.goals, france.fouls],
    [1, 1, 0],
  );
  const psg = view({ ...choice, teamId: "3" }).details;
  assert.deepEqual(
    [psg.matches.length, psg.goals, psg.fouls, psg.matches[0].batchId],
    [1, 1, 1, "clips"],
  );
  const none = view({ ...choice, teamId: "7" });
  assert.equal(none.noRecord, true);
  assert.equal(none.details, undefined);
  assert.equal(none.graph, false);
  assert.equal(view(choice).details.matches.length, 2);
  assert.equal(view({ query: "never found" }).results.length, 0);
  assert.equal(view({}).selected, undefined);
  assert.deepEqual(
    view({}).options.map((p) => p.name),
    ["Another player", "Helper", "Ousmane Dembélé"],
  );
  assert.equal(
    view({ query: "FRAN" }, sheetSettings(flags, "team"), data.teams).details
      .fouls,
    0,
  );
});
test("manual checkbox starts unchecked and ignores roster-only teams", () => {
  const manual = sheetSettings(
    { ...flags, player_full_name_match: false },
    "player",
  );
  const { players } = getHistoryRecords([single, batch], false, true, false);
  const state = { recordId: "2" };
  assert.equal(view({ query: "dembele" }, manual, players).selected, undefined);
  const original = view(state, manual, players);
  assert.equal(original.details.matches.length, 1);
  assert.deepEqual(
    original.teams.map((t) => t.team),
    ["France"],
  );
  assert.deepEqual(original.link.otherTeams, ["PSG"]);
  const checked = view({ ...state, combine: true }, manual, players);
  assert.equal(checked.details.matches.length, 2);
  assert.equal(checked.teams.length, 2);
  assert.equal(
    view({ ...state, combine: true, teamId: "3" }, manual, players).details
      .fouls,
    1,
  );
  assert.equal(view(state, manual, players).details.matches.length, 1);
});
test("assists and repeated history IDs, including a combined video", () => {
  const repeat = { ...single, matchId: 13 };
  const { players, teams } = getHistoryRecords(
    [single, batch, single, batch, repeat],
    true,
    true,
    true,
  );
  const helper = players.find((p) => p.name === "Helper");
  assert.deepEqual(
    [helper.goals, helper.assists, helper.matches.length],
    [0, 3, 3],
  );
  assert.equal(helper.byTeam.find((t) => t.team === "PSG").assists, 1);
  assert.equal(teams.find((t) => t.name === "France").goals, 2);
  assert.equal(teams.find((t) => t.name === "Belgium").fouls, 2);
  assert.equal(teams.find((t) => t.name === "PSG").matches.length, 1);
  assert.equal(
    getHistoryRecords([single, batch], false, true, true).players.some(
      (p) => p.name === "Helper",
    ),
    false,
  );
});
test("unidentified and victim-first events do not name the wrong person", () => {
  const match = {
    ...single,
    events: [
      { eventId: 2, eventType: "foul", playerName: "Victim" },
      {
        eventId: 4,
        eventType: "goal",
        playerName: "Unverified",
        identityUnconfirmed: true,
        teamName: "France",
      },
    ],
    occurBy: [
      { eventId: 2, role: "fouled", detectedPlayerName: "Victim" },
      { eventId: 2, role: "fouler", teamName: "Belgium", detectedJerseyNo: 3 },
    ],
  };
  const result = getHistoryRecords([match]);
  assert.equal(result.players.length, 0);
  assert.equal(result.teams.find((t) => t.name === "Belgium").fouls, 1);
});
test("whole-chart scale, zero counts, top five, expand, collapse and stable table order", () => {
  const rows = [0, 1, 2, 3, 4, 5, 6].map((i) => ({
    key: i,
    goals: i,
    fouls: i === 1 ? 8 : 0,
  }));
  const small = chartData(rows, false, false);
  assert.equal(small.maximum, 8);
  assert.equal(small.more, true);
  assert.deepEqual(
    small.visible.map((r) => r.key),
    [1, 6, 5, 4, 3],
  );
  assert.equal(chartData(rows, false, true).visible.length, 7);
  assert.equal(chartData(rows, false, false).visible.length, 5);
  assert.deepEqual(
    chartData(rows, true, false).visible.map((r) => r.key),
    [0, 1, 2, 3, 4],
  );
  assert.deepEqual(
    rows.map((r) => r.key),
    [0, 1, 2, 3, 4, 5, 6],
  );
  assert.equal(chartData([rows[0]], false, false).maximum, 1);
});
