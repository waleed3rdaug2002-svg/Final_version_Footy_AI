import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Keyboard,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from "react-native";
import { useSettings } from "./features";
import { getHistoryRecords } from "./services/performance";
import {
  chartData,
  emptySelection,
  performanceEnabled,
  performanceView,
  selectRecord,
  sheetSettings,
} from "./services/performanceView";

// 1. Load saved history once. Typing and tab switches work on these same records.
export function Performance({ api, open, history }) {
  const { flags } = useSettings();
  const enabled = performanceEnabled(flags);
  const [tab, setTab] = useState("team");
  const settings = sheetSettings(flags, tab);
  const { includeAssists, split, matchByName } = settings;
  const [records, setRecords] = useState({
    players: [],
    teams: [],
  });
  const [roster, setRoster] = useState([]);
  const [rosterError, setRosterError] = useState(false);
  const [status, setStatus] = useState("loading");
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    const request = controller.signal;
    setStatus("loading");
    setRoster([]);
    setRosterError(false);
    async function load() {
      try {
        const matches = await api.fetchAllMatches(request);
        if (request.aborted) return;
        setRecords(
          getHistoryRecords(matches, includeAssists, split, matchByName),
        );
        setStatus("ready");
      } catch {
        if (!request.aborted) setStatus("error");
        return;
      }
      if (matchByName) {
        try {
          const rows = await api.fetchPlayerTeams(request);
          if (!request.aborted) setRoster(rows);
        } catch {
          if (!request.aborted) setRosterError(true);
        }
      }
    }
    load();
    return () => controller.abort();
  }, [api, enabled, split, matchByName, includeAssists, retry]);
  const tabs = [];
  if (flags.team_performance) tabs.push("team");
  if (flags.player_performance) tabs.push("player");

  // 2. Native screen

  return (
    <ScrollView
      style={s.page}
      contentContainerStyle={s.content}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
    >
      <Pressable accessibilityRole="link" onPress={history} hitSlop={8}>
        <Text style={s.link}>‹ Match History</Text>
      </Pressable>
      <Text accessibilityRole="header" style={s.title}>
        Performance
      </Text>
      <View style={s.sheet}>
        {!enabled ? (
          <Text style={s.message}>Both performance sheets are turned off.</Text>
        ) : status === "loading" ? (
          <View style={s.loading}>
            <ActivityIndicator color="#13964c" />
            <Text style={s.muted}>Loading performance…</Text>
          </View>
        ) : status === "error" ? (
          <>
            <Text style={s.message}>Could not load saved matches.</Text>
            <Pressable
              accessibilityRole="button"
              style={s.more}
              onPress={() => setRetry(retry + 1)}
            >
              <Text style={s.link}>Retry</Text>
            </Pressable>
          </>
        ) : (
          <>
            <View style={s.tabs} accessibilityRole="tablist">
              {tabs.map((type) => {
                const active = type === settings.type;
                return (
                  <Pressable
                    key={type}
                    accessibilityRole="tab"
                    accessibilityState={{
                      selected: active,
                    }}
                    style={[s.tab, active && s.active]}
                    onPress={() => {
                      Keyboard.dismiss();
                      setTab(type);
                    }}
                  >
                    <Text style={[s.tabText, active && s.ink]}>
                      {type === "team"
                        ? "Team Performance"
                        : "Player Performance"}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            <Records
              key={[
                settings.type,
                settings.search,
                settings.split,
                settings.matchByName,
              ].join(":")}
              settings={settings}
              list={settings.player ? records.players : records.teams}
              roster={roster}
              rosterError={rosterError}
              open={open}
            />
          </>
        )}
      </View>
    </ScrollView>
  );
}

function Records({ settings, list, roster, rosterError, open }) {
  const [selection, set] = useState(emptySelection);
  const { type, search, player, showAssists } = settings;
  const view = performanceView(settings, list, roster, selection);
  const { selected, details, team, link } = view;
  const wide = useWindowDimensions().width > 760;
  const searchLabel = "Search by " + type + " name";
  const allLabel = "All " + type + "s";
  const options = view.options.map((row) => ({
    key: String(row.key),
    label: row.name + (row.team ? " · " + row.team : ""),
  }));
  const teams = view.teams.map((row) => ({
    key: String(row.key),
    label: row.team || row.name,
  }));

  function choose(row) {
    Keyboard.dismiss();
    set(row ? selectRecord(row, search) : emptySelection);
  }

  function openList() {
    set({
      ...emptySelection,
      showAll: true,
    });
  }

  return (
    <>
      {search && (
        <View style={[s.controls, wide && s.horizontal]}>
          <View
            style={[
              s.search,
              wide && {
                flex: 3,
              },
            ]}
          >
            <View accessible={false} style={s.icon}>
              <View style={s.ring} />
              <View style={s.handle} />
            </View>
            <TextInput
              value={selection.query}
              accessibilityLabel={searchLabel}
              placeholder={searchLabel}
              placeholderTextColor="#68736a"
              autoCorrect={false}
              autoCapitalize="none"
              returnKeyType="search"
              onChangeText={(query) =>
                set({
                  ...emptySelection,
                  query,
                })
              }
              style={s.input}
            />
            {!!selection.query && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Clear search"
                hitSlop={6}
                onPress={() => choose()}
              >
                <Text style={s.link}>Clear</Text>
              </Pressable>
            )}
          </View>
          <View
            style={
              wide && {
                flex: 2,
              }
            }
          >
            <Dropdown
              label={"Select a " + type}
              placeholder={view.listEnabled ? allLabel : "Select a " + type}
              value={selected ? String(selected.key) : ""}
              options={options}
              onChange={(key) =>
                choose(list.find((row) => String(row.key) === key))
              }
            />
          </View>
        </View>
      )}
      {!search && selected && (
        <Pressable
          accessibilityRole="button"
          onPress={openList}
          style={s.inlineAction}
        >
          <Text style={s.link}>‹ {allLabel}</Text>
        </Pressable>
      )}
      {!view.results.length ? (
        <Text style={s.message}>No matching {type} in saved history.</Text>
      ) : (
        !selected &&
        !view.table &&
        (search ? (
          <Text style={s.message}>
            {selection.query.trim()
              ? "Choose a matching " + type + " from the dropdown."
              : "Search for a " + type + " or choose one from the dropdown."}
          </Text>
        ) : (
          <Pressable
            style={s.more}
            accessibilityRole="button"
            onPress={openList}
          >
            <Text style={s.link}>Show all {type}s</Text>
          </Pressable>
        ))
      )}
      {link && (
        <Pressable
          accessibilityRole="checkbox"
          accessibilityState={{
            checked: selection.combine,
          }}
          onPress={() =>
            set({
              ...selection,
              combine: !selection.combine,
              teamId: "",
            })
          }
          style={s.filter}
        >
          <View style={[s.box, selection.combine && s.checked]}>
            <Text style={s.check}>{selection.combine ? "✓" : ""}</Text>
          </View>
          <Text
            style={[
              s.filterLabel,
              {
                flex: 1,
              },
            ]}
          >
            Include {link.otherTeams?.join(", ")} records with the same name for
            this player
          </Text>
        </Pressable>
      )}
      {view.teamFilter && (
        <View style={s.filter}>
          <Text style={s.filterLabel}>Filter by team</Text>
          <View
            style={{
              flex: 1,
              maxWidth: 340,
            }}
          >
            <Dropdown
              label="Filter by team"
              placeholder="All teams"
              value={team ? String(team.key) : ""}
              options={teams}
              onChange={(teamId) =>
                set({
                  ...selection,
                  teamId,
                })
              }
            />
          </View>
        </View>
      )}
      {view.teamFilter && settings.matchByName && rosterError && (
        <Text accessibilityRole="alert" style={s.note}>
          Could not load the roster. Only teams with saved events are available.
        </Text>
      )}
      {view.noRecord && (
        <Text accessibilityLiveRegion="polite" style={s.message}>
          No record found
        </Text>
      )}
      {details && (
        <RecordHeader record={details} assists={showAssists} wide={wide} />
      )}
      {view.graph && (
        <PerformanceChart
          key={[
            selected?.key,
            team?.key,
            selection.combine,
            selection.query,
          ].join(":")}
          rows={details ? details.matches : view.results}
          title={
            details
              ? "Match breakdown"
              : player
                ? "Player comparison"
                : "Team comparison"
          }
          breakdown={!!details}
        />
      )}
      {(details || view.table) && (
        <>
          <RecordTable
            record={details}
            list={view.results}
            player={player}
            assists={showAssists}
            choose={choose}
            open={open}
          />
          <Text style={s.note}>
            Totals use saved footage. Each History entry counts once, including
            repeat uploads.
          </Text>
        </>
      )}
    </>
  );
}

function Dropdown({ label, value, placeholder, options, onChange }) {
  const [shown, show] = useState(false);
  const text = options.find((o) => o.key === value)?.label || placeholder;

  return (
    <>
      <Pressable
        accessibilityRole="combobox"
        accessibilityLabel={label}
        accessibilityValue={{
          text,
        }}
        accessibilityState={{
          expanded: shown,
        }}
        style={s.select}
        onPress={() => {
          Keyboard.dismiss();
          show(true);
        }}
      >
        <Text
          style={[
            s.normal,
            {
              flex: 1,
            },
          ]}
        >
          {text}
        </Text>
        <Text style={s.ink}>▼</Text>
      </Pressable>
      <Modal
        visible={shown}
        transparent
        animationType="fade"
        onRequestClose={() => show(false)}
      >
        <View style={s.shade}>
          <Pressable
            style={StyleSheet.absoluteFill}
            accessibilityRole="button"
            accessibilityLabel="Close list"
            onPress={() => show(false)}
          />
          <View style={s.menu}>
            <Text style={s.menuTitle}>{label}</Text>
            <FlatList
              data={[
                {
                  key: "",
                  label: placeholder,
                },
                ...options,
              ]}
              keyExtractor={(item) => item.key}
              keyboardShouldPersistTaps="handled"
              renderItem={({ item }) => (
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{
                    selected: value === item.key,
                  }}
                  style={[s.option, item.key === value && s.selected]}
                  onPress={() => {
                    show(false);
                    onChange(item.key);
                  }}
                >
                  <Text
                    style={[
                      s.normal,
                      {
                        flex: 1,
                      },
                    ]}
                  >
                    {item.label}
                  </Text>
                  {item.key === value && <Text style={s.link}>✓</Text>}
                </Pressable>
              )}
            />
          </View>
        </View>
      </Modal>
    </>
  );
}

function RecordHeader({ record, assists, wide }) {
  const metrics = [
    ["Saved matches", record.matches.length],
    ["Goals", record.goals],
    ["Fouls committed", record.fouls],
  ];
  if (assists) metrics.push(["Assists", record.assists]);

  return (
    <View style={[s.header, wide && s.horizontal]}>
      <View
        style={
          wide && {
            flex: 1,
          }
        }
      >
        <Text style={[s.name, wide && s.alignLeft]}>{record.name}</Text>
        {!!record.team && (
          <Text style={[s.subName, wide && s.alignLeft]}>{record.team}</Text>
        )}
      </View>
      <View
        style={[
          s.metrics,
          wide && {
            width: assists ? 460 : 370,
          },
        ]}
      >
        {metrics.map(([label, value]) => (
          <View style={s.metric} key={label}>
            <Text style={s.caption}>{label}</Text>
            <Text style={s.total}>{value}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

function dateText(date) {
  const value = new Date(date);
  return isNaN(value.getTime()) ? "" : value.toLocaleString("en-GB");
}

function PerformanceChart({ rows, title, breakdown }) {
  const [expanded, expand] = useState(false);
  const { visible, maximum, more } = chartData(rows, breakdown, expanded);

  return (
    <View style={s.chart}>
      <View style={s.chartHeading}>
        <Text style={s.chartTitle}>{title}</Text>
        <View style={s.legend}>
          <View style={[s.swatch, s.green]} />
          <Text style={s.small}>Goals</Text>
          <View style={[s.swatch, s.orange]} />
          <Text style={s.small}>Fouls</Text>
        </View>
      </View>
      {visible.map((item) => {
        const match = "matchId" in item;
        const sub = match ? dateText(item.date) : item.team;
        return (
          <View key={match ? item.matchId : item.key} style={s.chartRow}>
            <View style={s.chartLabel}>
              <Text style={s.chartName}>{match ? item.title : item.name}</Text>
              {!!sub && <Text style={s.small}>{sub}</Text>}
            </View>
            <View style={{ flex: 1 }}>
              <Bar value={item.goals} maximum={maximum} goal />
              <Bar value={item.fouls} maximum={maximum} goal={false} />
            </View>
          </View>
        );
      })}
      {more && (
        <Pressable
          style={s.more}
          accessibilityRole="button"
          accessibilityState={{
            expanded,
          }}
          onPress={() => expand(!expanded)}
        >
          <Text style={s.link}>
            {expanded ? "Show fewer" : "Show all (" + rows.length + ")"}
          </Text>
        </Pressable>
      )}
    </View>
  );
}

function Bar({ goal, value, maximum }) {
  return (
    <View
      accessible
      accessibilityLabel={(goal ? "Goals " : "Fouls ") + value}
      style={s.bar}
    >
      <View style={s.track}>
        <View
          style={[
            goal ? s.green : s.orange,
            {
              height: 9,
              width: `${(100 * value) / maximum}%`,
            },
          ]}
        />
      </View>
      <Text style={s.barValue}>{value}</Text>
    </View>
  );
}

function RecordTable({ record, list, player, assists, choose, open }) {
  const rows = record ? record.matches : list;
  const labels = [record ? "Match" : player ? "Player" : "Team"];
  if (!record) labels.push("Saved matches");
  else if (player) labels.push("Shirt");
  labels.push("Goals", "Fouls committed");
  if (assists) labels.push("Assists");
  const first = {
    flex: labels.length === 5 ? 2.1 : 2.4,
  };
  const width = (label) => ({
    flex: label === "Fouls committed" || label === "Saved matches" ? 1.55 : 1,
  });

  return (
    <View style={s.table}>
      <View style={s.tableRow}>
        {labels.map((label, i) => (
          <Text
            key={label}
            style={[s.column, i === 0 ? [first, s.alignLeft] : width(label)]}
          >
            {label}
          </Text>
        ))}
      </View>
      {rows.map((row) => {
        const match = "matchId" in row;
        const title = match ? row.title : row.name;
        const sub = match ? dateText(row.date) : row.team;
        const values = [];
        if (!match) values.push(row.matches.length);
        else if (player)
          values.push(row.number == null ? "—" : "#" + row.number);
        values.push(row.goals, row.fouls);
        if (assists) values.push(row.assists);
        return (
          <Pressable
            key={match ? row.matchId : row.key}
            style={s.tableRow}
            accessibilityRole={match ? "link" : "button"}
            onPress={() => (match ? open(row.matchId) : choose(row))}
          >
            <View style={first}>
              <Text style={s.rowName}>{title}</Text>
              {!!sub && <Text style={s.small}>{sub}</Text>}
            </View>
            {values.map((value, i) => (
              <Text
                key={labels[i + 1]}
                style={[
                  s.cell,
                  width(labels[i + 1]),
                  labels[i + 1] === "Goals" && s.goals,
                ]}
              >
                {value}
              </Text>
            ))}
          </Pressable>
        );
      })}
    </View>
  );
}

// 3. Styles from the reference sheet and its phone breakpoints
const regular = "Lexend_400Regular";
const medium = "Lexend_600SemiBold";
const bold = "Lexend_700Bold";
const ink = "#0d1b10";
const muted = "#526056";
const line = "#e2ebe3";
const green = "#17612c";

const s = StyleSheet.create({
  page: {
    flex: 1,
    backgroundColor: "#f6f8f6",
  },
  content: {
    alignSelf: "center",
    width: "100%",
    maxWidth: 1000,
    paddingHorizontal: 10,
    paddingTop: 17,
    paddingBottom: 44,
  },
  title: {
    fontFamily: bold,
    fontSize: 25,
    color: ink,
    marginTop: 15,
    marginBottom: 18,
  },
  link: {
    fontFamily: medium,
    fontSize: 14,
    color: green,
  },
  horizontal: {
    flexDirection: "row",
    alignItems: "center",
  },
  alignLeft: {
    textAlign: "left",
  },
  ink: {
    color: ink,
  },
  normal: {
    fontFamily: regular,
    fontSize: 14,
    color: ink,
  },
  muted: {
    fontFamily: regular,
    color: muted,
    fontSize: 13,
  },
  small: {
    fontFamily: regular,
    color: muted,
    fontSize: 11,
    lineHeight: 16,
  },
  sheet: {
    backgroundColor: "#fff",
    borderWidth: 1,
    borderColor: "#e1eae3",
    borderRadius: 20,
    elevation: 2,
    shadowColor: "#000",
    shadowOffset: {
      width: 0,
      height: 4,
    },
    shadowRadius: 12,
    shadowOpacity: 0.04,
    paddingBottom: 6,
  },
  tabs: {
    flexDirection: "row",
    backgroundColor: "#f6f8f6",
    borderRadius: 14,
    padding: 5,
    margin: 10,
    gap: 6,
  },
  tab: {
    flex: 1,
    justifyContent: "center",
    paddingVertical: 11,
    paddingHorizontal: 3,
    borderRadius: 10,
    minHeight: 44,
  },
  tabText: {
    color: muted,
    fontFamily: medium,
    textAlign: "center",
    fontSize: 13,
  },
  active: {
    backgroundColor: "#13ec37",
  },
  controls: {
    gap: 12,
    marginHorizontal: 10,
    marginBottom: 10,
  },
  search: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: "#cedbd1",
    borderRadius: 12,
    minHeight: 49,
  },
  input: {
    fontFamily: regular,
    fontSize: 14,
    color: ink,
    flex: 1,
    minWidth: 0,
    paddingVertical: 12,
  },
  icon: {
    width: 18,
    height: 18,
  },
  ring: {
    width: 14,
    height: 14,
    borderRadius: 7,
    borderWidth: 1.7,
    borderColor: "#48604f",
  },
  handle: {
    position: "absolute",
    left: 10,
    top: 13,
    width: 8,
    height: 1.7,
    backgroundColor: "#48604f",
    transform: [
      {
        rotate: "45deg",
      },
    ],
  },
  select: {
    flexDirection: "row",
    gap: 8,
    alignItems: "center",
    justifyContent: "space-between",
    padding: 12,
    minHeight: 48,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#cedbd1",
  },
  filter: {
    flexDirection: "row",
    gap: 10,
    alignItems: "center",
    marginHorizontal: 10,
    marginBottom: 12,
  },
  filterLabel: {
    fontSize: 13,
    fontFamily: medium,
    color: "#415146",
  },
  inlineAction: {
    padding: 12,
  },
  box: {
    width: 21,
    height: 21,
    alignItems: "center",
    justifyContent: "center",
    borderColor: "#48604f",
    borderWidth: 1,
    borderRadius: 4,
  },
  checked: {
    backgroundColor: green,
    borderColor: green,
  },
  check: {
    color: "#fff",
    fontFamily: bold,
  },
  shade: {
    flex: 1,
    backgroundColor: "rgba(13,27,16,0.32)",
    justifyContent: "center",
    alignItems: "center",
    padding: 20,
  },
  menu: {
    maxHeight: "75%",
    backgroundColor: "white",
    borderRadius: 17,
    paddingHorizontal: 16,
    paddingBottom: 8,
    width: "100%",
    maxWidth: 450,
  },
  menuTitle: {
    paddingVertical: 16,
    fontFamily: bold,
    fontSize: 17,
    color: ink,
  },
  option: {
    minHeight: 48,
    flexDirection: "row",
    gap: 8,
    alignItems: "center",
    padding: 10,
    borderTopWidth: 1,
    borderColor: line,
  },
  selected: {
    backgroundColor: "#e6f9e9",
  },
  loading: {
    padding: 35,
    gap: 12,
    alignItems: "center",
  },
  message: {
    fontFamily: regular,
    color: ink,
    textAlign: "center",
    fontSize: 15,
    lineHeight: 23,
    paddingVertical: 30,
    paddingHorizontal: 16,
  },
  header: {
    backgroundColor: "#102b1c",
    borderRadius: 14,
    marginHorizontal: 10,
    marginTop: 2,
    marginBottom: 8,
    paddingVertical: 18,
    paddingHorizontal: 12,
    gap: 14,
    justifyContent: "space-between",
  },
  name: {
    fontFamily: bold,
    fontSize: 23,
    color: "white",
    textAlign: "center",
  },
  subName: {
    fontFamily: regular,
    fontSize: 15,
    color: "#c8ded0",
    marginTop: 4,
    textAlign: "center",
  },
  metrics: {
    flexDirection: "row",
    alignItems: "flex-end",
    justifyContent: "space-evenly",
    gap: 5,
  },
  metric: {
    flex: 1,
    alignItems: "center",
    justifyContent: "flex-end",
  },
  caption: {
    color: "#dbe9df",
    fontFamily: regular,
    fontSize: 12,
    textAlign: "center",
  },
  total: {
    fontSize: 28,
    color: "#65f884",
    fontFamily: bold,
    marginTop: 2,
    fontVariant: ["tabular-nums"],
  },
  chart: {
    backgroundColor: "#f6f9f6",
    marginHorizontal: 10,
    marginVertical: 8,
    borderWidth: 1,
    borderColor: line,
    paddingTop: 14,
    paddingHorizontal: 12,
    paddingBottom: 6,
    borderRadius: 14,
  },
  chartHeading: {
    flexDirection: "row",
    gap: 6,
    flexWrap: "wrap",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 10,
  },
  chartTitle: {
    fontFamily: bold,
    fontSize: 15,
    color: ink,
  },
  legend: {
    flexDirection: "row",
    gap: 5,
    alignItems: "center",
  },
  swatch: {
    width: 10,
    height: 10,
    borderRadius: 3,
  },
  green: {
    backgroundColor: "#13964c",
  },
  orange: {
    backgroundColor: "#df821d",
  },
  chartRow: {
    flexDirection: "row",
    gap: 10,
    borderTopWidth: 1,
    borderColor: line,
    paddingVertical: 10,
    alignItems: "center",
  },
  chartLabel: {
    width: "38%",
    gap: 2,
  },
  chartName: {
    fontFamily: medium,
    fontSize: 12,
    color: ink,
  },
  bar: {
    flexDirection: "row",
    gap: 6,
    alignItems: "center",
    minHeight: 19,
  },
  track: {
    flex: 1,
    backgroundColor: "#e4ece6",
    borderRadius: 5,
    overflow: "hidden",
  },
  barValue: {
    fontFamily: bold,
    fontSize: 12,
    textAlign: "right",
    minWidth: 16,
    color: ink,
    fontVariant: ["tabular-nums"],
  },
  more: {
    alignSelf: "center",
    justifyContent: "center",
    minHeight: 44,
    paddingHorizontal: 12,
  },
  table: {
    marginHorizontal: 10,
  },
  tableRow: {
    flexDirection: "row",
    alignItems: "center",
    borderBottomWidth: 1,
    borderColor: "#e7eee8",
    gap: 4,
    paddingVertical: 13,
    paddingHorizontal: 3,
  },
  rowName: {
    fontFamily: medium,
    color: green,
    fontSize: 13,
    marginBottom: 3,
  },
  column: {
    fontFamily: regular,
    fontSize: 11,
    color: "#56665a",
    textAlign: "center",
  },
  cell: {
    fontFamily: medium,
    fontSize: 13,
    color: ink,
    textAlign: "center",
    fontVariant: ["tabular-nums"],
  },
  goals: {
    color: "#147031",
  },
  note: {
    fontFamily: regular,
    fontSize: 12,
    lineHeight: 18,
    color: muted,
    padding: 14,
  },
});
