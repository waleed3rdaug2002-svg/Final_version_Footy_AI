import React, { useEffect, useState } from "react";
import { Pressable, RefreshControl, Text, View } from "react-native";
import { Api } from "./api";
import {
  type User,
  type MatchRecord,
  type Summary,
  type Features,
  chronological,
  scoreboard,
  visibleEvents,
  eventView,
  fallbackFeatures,
  mediaUrl,
  clock,
  label,
  playerLabel,
} from "./domain";
import {
  Page,
  Title,
  Heading,
  Body,
  Card,
  Button,
  ErrorText,
  Loading,
  Score,
  styles,
  colors,
} from "./ui";
import { VideoCard } from "./VideoCard";

export function MatchesScreen({
  api,
  user,
  home,
  onUpload,
  onPredictions,
  onSummary,
}: {
  api: Api;
  user: User;
  home: boolean;
  onUpload: () => void;
  onPredictions: () => void;
  onSummary: (id: number) => void;
}) {
  const [matches, setMatches] = useState<MatchRecord[]>([]),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [refresh, setRefresh] = useState(0);
  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    async function load() {
      try {
        const list = await api.matches(user.userId);
        if (alive) {
          setMatches(chronological(list));
          setError("");
        }
      } catch (e) {
        if (alive) setError((e as Error).message);
      } finally {
        if (alive) {
          setLoading(false);
          if (!home) timer = setTimeout(load, 8000);
        }
      }
    }
    load();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [api, user.userId, home, refresh]);
  const shown = home ? matches.slice(0, 5) : matches;
  return (
    <Page
      refreshControl={
        <RefreshControl
          refreshing={loading}
          onRefresh={() => {
            setLoading(true);
            setRefresh((n) => n + 1);
          }}
          tintColor={colors.primary}
        />
      }
    >
      {home ? (
        <>
          <Body muted>Welcome back, {user.username}</Body>
          <Title>FootyAI</Title>
          <Heading>Quick Actions</Heading>
          <Button title="Upload Match →" onPress={onUpload} />
          <Button secondary title="AI Predictions →" onPress={onPredictions} />
          <Heading>Recent Analysis</Heading>
        </>
      ) : (
        <Title>AI Predictions</Title>
      )}
      <ErrorText message={error} />
      {error && (
        <Button
          secondary
          title="Retry"
          onPress={() => setRefresh((n) => n + 1)}
        />
      )}
      {loading && <Loading />}
      {!loading && !shown.length && !error && (
        <Card>
          <Body muted>
            {home ? "No analysis yet" : "No uploaded matches found"}
          </Body>
          <Button title="Upload Match" onPress={onUpload} />
        </Card>
      )}
      {shown.map((match, i) => {
        const date = new Date(match.matchDate);
        const day = Number.isNaN(date.getTime())
          ? "Unknown Date"
          : date.toLocaleDateString();
        const previous = shown[i - 1];
        return (
          <View key={match.matchId} style={{ gap: 12 }}>
            {!home &&
              (!previous ||
                new Date(previous.matchDate).toLocaleDateString() !== day) && (
                <Heading>{day}</Heading>
              )}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Open match ${match.matchId}`}
              onPress={() => onSummary(match.matchId)}
            >
              <Card>
                <View style={styles.spread}>
                  <View style={{ flex: 1, gap: 7 }}>
                    <Heading>Match #{match.matchId}</Heading>
                    <Body muted>{match.location || "Analysis ready"}</Body>
                    <Body muted>
                      {Number.isNaN(date.getTime())
                        ? "Date unavailable"
                        : date.toLocaleString()}
                    </Body>
                  </View>
                  <Text style={[styles.title, { color: colors.primary }]}>
                    ›
                  </Text>
                </View>
              </Card>
            </Pressable>
          </View>
        );
      })}
    </Page>
  );
}

export function SummaryScreen({
  api,
  matchId,
  onReferences,
}: {
  api: Api;
  matchId: number;
  onReferences: (id: number) => void;
}) {
  const [summary, setSummary] = useState<Summary | null>(null),
    [features, setFeatures] = useState<Features>(fallbackFeatures),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [refresh, setRefresh] = useState(0),
    [tab, setTab] = useState<"events" | "highlights">("events"),
    [filter, setFilter] = useState("all");
  useEffect(() => {
    let alive = true;
    setLoading(true);
    Promise.all([
      api.summary(matchId),
      api.features().catch(() => {
        if (alive)
          setNotice(
            "Feature settings could not be loaded; showing goals and fouls.",
          );
        return fallbackFeatures;
      }),
    ])
      .then(([value, flags]) => {
        if (alive) {
          setSummary(value);
          setFeatures(flags);
          setError("");
        }
      })
      .catch((e) => {
        if (alive) setError(e.message);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [api, matchId, refresh]);
  const events = summary ? visibleEvents(summary, features) : [];
  const category = (type: string) => (type.endsWith("_card") ? "card" : type);
  const categories = [
    "all",
    ...new Set(
      events
        .filter((e) => e.clipFileLocation)
        .map((e) => category(e.eventType)),
    ),
  ];
  const clips = events
    .filter(
      (e) =>
        e.clipFileLocation &&
        (filter === "all" || category(e.eventType) === filter),
    )
    .filter(
      (e, i, a) =>
        a.findIndex((v) => v.clipFileLocation === e.clipFileLocation) === i,
    );
  const reload = () => {
    setNotice("");
    setRefresh((n) => n + 1);
  };
  return (
    <Page
      refreshControl={
        <RefreshControl refreshing={loading} onRefresh={reload} />
      }
    >
      <Title>{tab === "events" ? "Match Summary" : "Match Highlights"}</Title>
      <ErrorText message={error} />
      {error && <Button title="Retry" onPress={reload} />}
      <ErrorText message={notice} />
      {loading && <Loading />}
      {summary && (
        <>
          <Score scores={scoreboard(summary)} />
          <Body muted>
            {new Date(summary.match.matchDate).toLocaleString()} ·{" "}
            {summary.match.location || "Unknown location"}
          </Body>
          <View style={styles.row}>
            <View style={{ flex: 1 }}>
              <Button
                secondary={tab !== "events"}
                title="Match Events"
                onPress={() => setTab("events")}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Button
                secondary={tab !== "highlights"}
                title="Highlights"
                onPress={() => {
                  setTab("highlights");
                  reload();
                }}
              />
            </View>
          </View>
          <Heading>Original video</Heading>
          {summary.originalVideoUrl ? (
            <VideoCard
              url={mediaUrl(api.base, summary.originalVideoUrl)!}
              title="Original match video"
              playLabel="▶ Play original video"
            />
          ) : <Body muted>The original video is unavailable for this match.</Body>}
          {tab === "events" ? (
            <>
              <Heading>Match Events</Heading>
              {!events.length && (
                <Body muted>No events found for the enabled features.</Body>
              )}
              {events.map((event) => {
                const view = eventView(event, summary.occurBy, features);
                return (
                  <Card key={event.eventId}>
                    <Body muted>
                      {label(event.eventType)} · {clock(view.time)}
                    </Body>
                    <Heading>{view.title}</Heading>
                    {event.description && <Body>{event.description}</Body>}
                    {view.rows
                      .filter((r) => r.role && r.role !== "scorer")
                      .map((r, i) => (
                        <Body key={i} muted>
                          {label(r.role!)}:{" "}
                          {playerLabel(
                            r.detectedPlayerName,
                            r.detectedJerseyNo,
                          ) || "Name not confirmed"}
                        </Body>
                      ))}
                    {event.clipFileLocation && (
                      <VideoCard
                        url={mediaUrl(api.base, event.clipFileLocation)!}
                        title="Event highlight"
                        detail={`${clock(event.clipStartSec)}–${clock(event.clipEndSec)}`}
                      />
                    )}
                  </Card>
                );
              })}
              {summary.players.length > 0 && (
                <>
                  <Heading>Players</Heading>
                  {summary.players.map((player) => (
                    <Card key={player.playerId}>
                      <Heading>
                        {playerLabel(player.name, player.jerseyNo) ||
                          "Name not confirmed"}
                      </Heading>
                      {/* Player reference-image action disabled at the user's request.
                      <Button
                        secondary
                        title="Reference images"
                        onPress={() => onReferences(player.playerId)}
                      />
                      */}
                    </Card>
                  ))}
                </>
              )}
            </>
          ) : (
            <>
              <View style={[styles.row, { flexWrap: "wrap" }]}>
                {categories.map((c) => (
                  <Pressable
                    key={c}
                    accessibilityRole="button"
                    accessibilityState={{ selected: filter === c }}
                    style={[
                      styles.chip,
                      filter === c && {
                        backgroundColor: colors.pale,
                        borderColor: colors.primary,
                      },
                    ]}
                    onPress={() => setFilter(c)}
                  >
                    <Body>
                      {c === "all" ? "All" : c === "card" ? "Cards" : label(c)}
                    </Body>
                  </Pressable>
                ))}
              </View>
              {filter === "all" && summary.reelUrl && (
                <VideoCard
                  url={mediaUrl(api.base, summary.reelUrl)!}
                  title="Match highlight reel"
                />
              )}
              {clips.map((event) => (
                <VideoCard
                  key={event.eventId}
                  url={mediaUrl(api.base, event.clipFileLocation)!}
                  title={eventView(event, summary.occurBy, features).title}
                  detail={`${clock(event.clipStartSec)}–${clock(event.clipEndSec)}`}
                />
              ))}
              {!clips.length && (
                <Body muted>No highlight clips found for this filter.</Body>
              )}
            </>
          )}
        </>
      )}
    </Page>
  );
}
