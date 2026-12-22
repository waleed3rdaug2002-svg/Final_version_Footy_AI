import React, { useState } from "react";
import { View } from "react-native";
import { eventView, visibleEvents, mediaUrl } from "./domain";
import { useSettings } from "./features";
import { VideoCard } from "./VideoCard";
import { Choice } from "./Choice";
import { Body, Heading, Button } from "./ui";
import { eventGroups } from "./SummaryScreen";

export function Highlights({ api, matches, open }) {
  const settings = useSettings();
  const { flags } = settings;
  const choices = flags.all_match_highlights ? ["All", "Goals", "Fouls"] : [];
  if (flags.master_highlights) choices.push("Master Highlights");
  const [selected, set] = useState("");
  const tab = choices.includes(selected) ? selected : choices[0];
  if (!tab) return <Body muted>Highlights are turned off.</Body>;
  const type = tab === "Goals" ? "goal" : tab === "Fouls" ? "foul" : "";
  const cards = matches
    .map((match) => {
      const events = visibleEvents(match, settings).filter(
        (e) => !type || e.eventType === type,
      );
      const reel = mediaUrl(
        api.base,
        tab === "Master Highlights" ? match.reelUrl : match.eventReels?.[type],
      );
      const groups =
        tab === "Master Highlights" || reel ? [] : eventGroups(api, events);
      if (!reel && !groups.length) return null;
      return (
        <View key={match.match.matchId} style={{ gap: 10 }}>
          <Heading>{match.teams.map((t) => t.teamName).join(" vs ")}</Heading>
          <Body muted>
            Match #{match.match.matchId} ·{" "}
            {new Date(match.match.matchDate).toLocaleDateString()}
          </Body>
          {reel && <VideoCard key={reel} url={reel} title={tab} />}
          {groups.map(([url, items]) => (
            <VideoCard
              key={url}
              url={url}
              title={items
                .map((e) => eventView(e, match.occurBy, settings).title)
                .join(" · ")}
            />
          ))}
          <Button
            secondary
            title="View full summary"
            onPress={() => open(match.match.matchId)}
          />
        </View>
      );
    })
    .filter(Boolean);

  return (
    <>
      <Choice options={choices} value={tab} onChange={set} />
      {cards.length ? cards : <Body muted>No matching videos found.</Body>}
    </>
  );
}
