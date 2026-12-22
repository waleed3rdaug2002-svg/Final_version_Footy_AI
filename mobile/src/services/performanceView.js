import { searchName, sameNameRecord, teamsForPlayer } from "./performance.js";

export const emptySelection = {
  query: "",
  recordId: "",
  teamId: "",
  showAll: false,
  combine: false,
};

export function performanceEnabled(flags) {
  return !!(flags.team_performance || flags.player_performance);
}

export function sheetSettings(flags, requested) {
  const player = !!(
    flags.player_performance &&
    (requested === "player" || !flags.team_performance)
  );
  const split = !!(flags.player_performance && flags.player_team_filter);
  const includeAssists = !!(
    flags.player_performance && flags.performance_include_assisters
  );
  return {
    player,
    type: player ? "player" : "team",
    split,
    includeAssists,
    showAssists: player && includeAssists,
    matchByName: split && !!flags.player_full_name_match,
    search: !!flags.performance_search,
    charts: player
      ? flags.player_performance_chart
      : flags.team_performance_chart,
    initialTable: player
      ? flags.show_players_initially
      : flags.show_teams_initially,
    initialChart: player
      ? flags.show_player_chart_initially
      : flags.show_team_chart_initially,
  };
}

export function selectRecord(row, search) {
  return {
    ...emptySelection,
    recordId: String(row.key),
    query: search ? row.name : "",
  };
}

export function performanceView(settings, list, roster, state) {
  const query = settings.search ? searchName(state.query) : "";
  const results = list.filter((row) => searchName(row.name).includes(query));
  const selected =
    query && results.length === 1
      ? results[0]
      : results.find((row) => String(row.key) === state.recordId);
  const listEnabled = settings.initialTable || state.showAll;
  const table = !selected && results.length > 0 && listEnabled;
  const teamFilter = !!(selected && settings.player && settings.split);
  let record = selected;
  let teams = [];
  let link = null;
  if (selected && teamFilter) {
    if (settings.matchByName) {
      teams = teamsForPlayer(selected, roster);
    } else {
      link = sameNameRecord(selected, list);
      if (link && state.combine) record = link;
      teams = record?.byTeam || [];
    }
  }
  const team = teams.find((row) => String(row.key) === state.teamId);
  const noRecord = team?.matches.length === 0;
  return {
    results,
    selected,
    teams,
    team,
    link,
    noRecord,
    table,
    listEnabled,
    teamFilter,
    options: listEnabled || selected ? list : results,
    details: noRecord ? undefined : team || record,
    graph: !!(
      settings.charts &&
      !noRecord &&
      (selected || (table && settings.initialChart))
    ),
  };
}

// The chart may sort a copy. History and the alphabetical table keep their order.
export function chartData(rows, breakdown, expanded) {
  const items = rows.slice();
  if (!breakdown) items.sort((a, b) => b.goals + b.fouls - (a.goals + a.fouls));
  const maximum = items.reduce(
    (scale, row) => Math.max(scale, row.goals, row.fouls),
    1,
  );
  return {
    maximum,
    visible: expanded ? items : items.slice(0, 5),
    more: items.length > 5,
  };
}
