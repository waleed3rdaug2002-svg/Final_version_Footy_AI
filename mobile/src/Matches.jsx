import React, { useEffect, useState } from "react";
import { Alert, Pressable, Text, View, RefreshControl } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { eventView, visibleEvents, scoreboard, clock } from "./domain";
import { useSettings } from "./features";
import { Highlights } from "./Highlights";
import { performanceEnabled } from "./services/performanceView";
import {
  Body,
  Button,
  Card,
  Heading,
  Loading,
  Title,
  ErrorText,
  Page,
  styles,
  colors,
} from "./ui";

function useFavorites(api, user) {
  const { flags: f } = useSettings();
  const server =
    f.authentication === false
      ? f.guest_favorites_backend
      : f.favorite_matches_backend;
  const enabled = !!(server || f.favorite_matches);
  const key = "footy.favorites:" + api.base + ":" + user.userId;
  const [ids, setIds] = useState([]);
  const [error, report] = useState("");
  const [busy, block] = useState(true);
  const token = user.favoriteToken;
  const headers = token
    ? {
        Authorization: "Bearer " + token,
      }
    : {};

  useEffect(() => {
    let current = true;
    if (!enabled) return;
    block(true);
    report("");
    setIds([]);
    const load = server
      ? api.request("/api/favorites", {
          headers,
        })
      : AsyncStorage.getItem(key).then((v) => JSON.parse(v || "[]"));
    load
      .then((v) => {
        if (current) setIds(v);
      })
      .catch((e) => {
        if (current) report(e.message);
      })
      .finally(() => {
        if (current) block(false);
      });
    return () => {
      current = false;
    };
  }, [key, token, api, enabled, server]);

  async function toggle(id) {
    if (busy) return;
    block(true);
    report("");
    try {
      const add = !ids.includes(id);
      if (server)
        setIds(
          await api.request("/api/favorites/" + id, {
            method: add ? "PUT" : "DELETE",
            headers,
          }),
        );
      else {
        const next = add ? [...ids, id] : ids.filter((i) => i !== id);
        await AsyncStorage.setItem(key, JSON.stringify(next));
        setIds(next);
      }
    } catch (e) {
      report(e.message);
    } finally {
      block(false);
    }
  }
  return {
    ids,
    enabled,
    busy,
    error,
    toggle,
  };
}

function QuickActions({ go, favorites }) {
  const { flags: f } = useSettings();
  const actions = [
    ["upload", "Upload Match", "↑"],
    ["history", "AI Analysis", "☆"],
  ];
  if (performanceEnabled(f)) actions.push(["performance", "Performance", "▥"]);
  if (f.home_highlights && (f.master_highlights || f.all_match_highlights))
    actions.push(["highlights", "Highlights", "▶"]);

  return (
    <>
      <View>
        <Body muted>Welcome back</Body>
        <Title>
          Footy
          <Text style={{ color: colors.primary }}>AI</Text>
        </Title>
      </View>
      <Heading>Quick Actions</Heading>
      <View
        style={{
          flexDirection: "row",
          flexWrap: "wrap",
          gap: 10,
        }}
      >
        {actions.map(([page, title, icon]) => (
          <Pressable
            key={page}
            accessibilityRole="button"
            onPress={() => go(page)}
            style={[
              styles.card,
              {
                flexBasis: "46%",
                flexGrow: 1,
                alignItems: "center",
                justifyContent: "center",
                minHeight: 110,
              },
            ]}
          >
            <Text
              style={{
                fontSize: 26,
                color: "#087E3E",
              }}
            >
              {icon}
            </Text>
            <Body>{title}</Body>
          </Pressable>
        ))}
      </View>
      {f.player_reference_images && (
        <Button secondary title="Player photos" onPress={() => go("photos")} />
      )}
      {favorites && (
        <Button
          secondary
          title="★  Favorites"
          onPress={() => go("favorites")}
        />
      )}
      <View style={styles.spread}>
        <Heading>Recent Matches</Heading>
        <Pressable accessibilityRole="button" onPress={() => go("history")}>
          <Body>See all ›</Body>
        </Pressable>
      </View>
    </>
  );
}

function MatchCard({ item, home, favorites, remove, open }) {
  const settings = useSettings();
  const { flags: f } = settings;
  const [expanded, expand] = useState(false);
  const events = visibleEvents(item, settings);
  const id = item.match.matchId;
  const key = "match:" + id;
  const goals = events.filter((e) => e.eventType === "goal").length;
  const fouls = events.filter((e) => e.eventType === "foul").length;

  return (
    <Card>
      <View style={styles.spread}>
        <Body muted>
          #{id} · {new Date(item.match.matchDate).toLocaleDateString()}
        </Body>
        {favorites.enabled && (
          <Pressable
            disabled={favorites.busy}
            accessibilityRole="button"
            accessibilityLabel={
              favorites.ids.includes(key) ? "Remove favorite" : "Add favorite"
            }
            onPress={() => favorites.toggle(key)}
            hitSlop={10}
          >
            <Text
              style={{
                fontSize: 26,
                color: "#087e3e",
              }}
            >
              {favorites.ids.includes(key) ? "★" : "☆"}
            </Text>
          </Pressable>
        )}
      </View>
      <View style={styles.row}>
        {scoreboard(item).map((t, i) => (
          <View
            key={i}
            style={{
              flex: 1,
              alignItems: "center",
            }}
          >
            <Heading>{t.score}</Heading>
            <Body>{t.team_name}</Body>
          </View>
        ))}
      </View>
      <Body muted>
        {goals} goals · {fouls} fouls · {events.length} total
      </Body>
      {(home || expanded) &&
        events.slice(0, expanded ? undefined : 4).map((e) => (
          <View key={e.eventId} style={{ gap: 5 }}>
            <View style={styles.rule} />
            <Body>{eventView(e, item.occurBy, settings).title}</Body>
            <Body muted>
              {clock(e.timeSec)} {e.teamName}
            </Body>
          </View>
        ))}
      {((home && events.length > 4) ||
        (!home && f.show_history_events && events.length > 0)) && (
        <Button
          secondary
          title={expanded ? "Show less" : "Show events"}
          onPress={() => expand(!expanded)}
        />
      )}
      <Button secondary title="View full summary" onPress={() => open(id)} />
      {f.delete_match && (
        <Pressable accessibilityRole="button" onPress={remove}>
          <Text
            style={[
              styles.error,
              {
                textAlign: "center",
                padding: 6,
              },
            ]}
          >
            Delete match
          </Text>
        </Pressable>
      )}
    </Card>
  );
}

export function MatchesScreen({ api, user, screen, navigate, onSummary }) {
  const [matches, set] = useState([]);
  const [error, report] = useState("");
  const [busy, loading] = useState(true);
  const [version, refresh] = useState(0);
  const favorites = useFavorites(api, user);
  const home = screen === "home";
  const { flags } = useSettings();

  useEffect(() => {
    const c = new AbortController();
    loading(true);
    report("");
    set([]);
    api
      .request(
        "/api/history/summaries" + (home ? "?limit=3" : ""),
        {
          signal: c.signal,
        },
        60000,
      )
      .then((data) => {
        if (!c.signal.aborted) set(data);
      })
      .catch((e) => {
        if (!c.signal.aborted) report(e.message);
      })
      .finally(() => {
        if (!c.signal.aborted) loading(false);
      });
    return () => c.abort();
  }, [api, screen, version]);
  const shown = matches.filter(
    (m) =>
      screen !== "favorites" ||
      favorites.ids.includes("match:" + m.match.matchId),
  );

  function remove(id) {
    Alert.alert(
      "Delete match #" + id + "?",
      "This permanently removes the result, events and written summaries from shared history.",
      [
        {
          text: "Cancel",
          style: "cancel",
        },
        {
          text: "Delete",
          style: "destructive",
          onPress: async () => {
            try {
              await api.request("/api/matches/" + id, {
                method: "DELETE",
              });
              refresh((v) => v + 1);
            } catch (e) {
              Alert.alert("Could not delete match", e.message);
            }
          },
        },
      ],
    );
  }

  return (
    <Page
      key={screen}
      refreshControl={
        <RefreshControl
          refreshing={busy}
          onRefresh={() => refresh((v) => v + 1)}
        />
      }
    >
      {home ? (
        <QuickActions go={navigate} favorites={favorites.enabled} />
      ) : (
        <Title>
          {screen === "history"
            ? "Match History"
            : screen === "favorites"
              ? "Favorites"
              : "Highlights"}
        </Title>
      )}
      {screen === "history" && performanceEnabled(flags) && (
        <Button
          secondary
          title="Performance"
          onPress={() => navigate("performance")}
        />
      )}
      {screen === "history" && favorites.enabled && (
        <Button
          secondary
          title="View favorites"
          onPress={() => navigate("favorites")}
        />
      )}
      <ErrorText message={error || favorites.error} />
      {busy ? (
        <Loading />
      ) : error ? (
        <Button title="Retry" onPress={() => refresh((v) => v + 1)} />
      ) : screen === "highlights" ? (
        <Highlights api={api} matches={matches} open={onSummary} />
      ) : shown.length ? (
        shown.map((item) => (
          <MatchCard
            key={item.match.matchId}
            favorites={favorites}
            home={home}
            item={item}
            remove={() => remove(item.match.matchId)}
            open={onSummary}
          />
        ))
      ) : (
        <Body muted>
          {screen === "favorites"
            ? "Star a match in History to save it here."
            : "No saved matches yet."}
        </Body>
      )}
    </Page>
  );
}
