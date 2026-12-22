import React, { useEffect, useState } from "react";
import { View } from "react-native";
import {
  Page,
  Title,
  Heading,
  Body,
  Card,
  Loading,
  ErrorText,
  Score,
  Button,
} from "./ui";
import {
  clock,
  mediaUrl,
  eventView,
  visibleEvents,
  scoreboard,
} from "./domain";
import { useSettings } from "./features";
import {
  countPassesByTeam,
  eventsForTeam,
  getGoalAssister,
  getGoalBuildUp,
  getPassDetails,
  isPass,
  unassignedGoalNotice,
} from "./services/eventVisibility";
import { WrittenMatchSummary } from "./WrittenMatchSummary";
import { VideoCard } from "./VideoCard";
import { Choice } from "./Choice";

function passLabel(e, match) {
  const { passer, receiver } = getPassDetails(e, match);
  return passer + " → " + receiver;
}

function Incident({ event, match }) {
  const settings = useSettings();
  const { flags } = settings;
  const assist = flags.show_assister_on_goal && getGoalAssister(event, match);
  const build = flags.show_goal_build_up ? getGoalBuildUp(event, match) : [];

  return (
    <View style={{ gap: 4 }}>
      <Body>
        {clock(event.timeSec)} ·{" "}
        {isPass(event)
          ? passLabel(event, match)
          : eventView(event, match.occurBy, settings).title}
      </Body>
      {!!assist && <Body muted>Assist · {assist}</Body>}
      {build.length > 0 && (
        <>
          <Body muted>Goal build-up</Body>
          {build.map((p) => (
            <Body muted key={p.eventId}>
              {passLabel(p, match)}
            </Body>
          ))}
        </>
      )}
    </View>
  );
}

export function eventGroups(api, events) {
  const groups = new Map();
  for (const e of events) {
    const url = mediaUrl(api.base, e.clipFileLocation);
    if (url) groups.set(url, [...(groups.get(url) || []), e]);
  }
  return Array.from(groups.entries());
}

export function SummaryScreen({ api, matchId }) {
  const [match, setMatch] = useState(undefined);
  const [selection, setSelection] = useState("");
  const [error, setError] = useState("");
  const [version, reload] = useState(0);
  const settings = useSettings();
  const { flags } = settings;

  useEffect(() => {
    let alive = true;
    setError("");
    setMatch(undefined);
    api
      .summary(matchId)
      .then((m) => {
        if (alive) setMatch(m);
      })
      .catch((e) => {
        if (alive) setError(e.message);
      });
    return () => {
      alive = false;
    };
  }, [api, matchId, version]);
  if (error)
    return (
      <Page>
        <ErrorText message={error} />
        <Button title="Retry" onPress={() => reload(version + 1)} />
      </Page>
    );
  if (!match) return <Loading />;
  const team = flags.summary_team_filter ? selection : "";
  const names = match.teams.map((t) => t.teamName);
  const selected = eventsForTeam(visibleEvents(match, settings), team);
  const totals = flags.show_pass_count
    ? countPassesByTeam(
        selected,
        team ? [team] : names,
        flags.show_pass_details,
      )
    : [];
  const events = selected.filter(
    (e) => !isPass(e) || (!flags.show_pass_count && flags.show_pass_details),
  );
  const reel =
    !team && flags.master_highlights && mediaUrl(api.base, match.reelUrl);
  const groups = eventGroups(api, events);
  const unassigned = unassignedGoalNotice(match);
  const scoreboardSelection =
    flags.summary_team_filter && !flags.summary_team_chips;

  return (
    <Page>
      <Title>Match summary</Title>
      <Body muted>
        Match #{matchId} ·{" "}
        {new Date(match.match.matchDate).toLocaleDateString()}
      </Body>
      <Score
        scores={scoreboard(match)}
        onSelect={scoreboardSelection ? setSelection : undefined}
        selection={team}
      />
      {!!unassigned && <Body muted>{unassigned}</Body>}
      {flags.summary_team_filter &&
        (flags.summary_team_chips ? (
          <Choice
            options={["All Teams", ...names]}
            value={team || "All Teams"}
            onChange={(s) => setSelection(s === "All Teams" ? "" : s)}
          />
        ) : (
          <Button
            secondary
            title={team ? "Show all teams" : "Select a team on the scoreboard"}
            disabled={!team}
            onPress={() => setSelection("")}
          />
        ))}
      {!!reel && <VideoCard key={reel} url={reel} title="Master highlights" />}
      <WrittenMatchSummary
        key={team}
        api={api}
        team={team}
        path={"/api/matches/" + matchId}
        types={events.map((e) => e.eventType)}
        location={match.match.location}
      />
      {totals.length > 0 && <Heading>Passes</Heading>}
      {totals.map((t) => (
        <Card key={t.team}>
          <Heading>
            {t.team} · {t.count}
          </Heading>
          {t.passes?.map((p) => (
            <Body muted key={p.eventId}>
              {clock(p.timeSec)} · {passLabel(p, match)}
            </Body>
          ))}
        </Card>
      ))}
      <Heading>{team || "Match"} highlights</Heading>
      {!team &&
        Object.entries(match.eventReels || {}).map(([kind, path]) => (
          <VideoCard
            key={path}
            title={kind === "goal" ? "Goals" : "Fouls"}
            url={mediaUrl(api.base, path)}
          />
        ))}
      {groups.map(([url, items]) => (
        <View key={url} style={{ gap: 8 }}>
          <VideoCard
            url={url}
            title={items
              .map((e) => eventView(e, match.occurBy, settings).title)
              .join(" · ")}
            detail={
              clock(items[0].clipStartSec) + " – " + clock(items[0].clipEndSec)
            }
          />
          {items
            .filter(
              (e) =>
                e.eventType === "goal" &&
                ((flags.show_goal_build_up &&
                  getGoalBuildUp(e, match).length) ||
                  (flags.show_assister_on_goal && getGoalAssister(e, match))),
            )
            .map((e) => (
              <Incident key={e.eventId} event={e} match={match} />
            ))}
        </View>
      ))}
      {events
        .filter((e) => !mediaUrl(api.base, e.clipFileLocation))
        .map((e) => (
          <Card key={e.eventId}>
            <Incident match={match} event={e} />
          </Card>
        ))}
      {!events.length && !totals.length && (
        <Body muted>No events for this selection.</Body>
      )}
    </Page>
  );
}
