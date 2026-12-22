import React, { useState, useEffect } from "react";
import { Title, Field, Page, Button, ErrorText, Body } from "./ui";
import { searchName } from "./services/performance";
import { useSettings } from "./features";
import { Choice } from "./Choice";

export function RosterScreen({ api, open }) {
  const [query, search] = useState("");
  const [team, setTeam] = useState("");
  const [roster, setRoster] = useState([]);
  const [error, setError] = useState("");
  const { flags } = useSettings();

  useEffect(() => {
    if (flags.player_reference_images)
      api
        .request("/api/players/roster")
        .then(setRoster)
        .catch((e) => setError(e.message));
  }, [api, flags.player_reference_images]);
  if (!flags.player_reference_images)
    return <Body>Player photos are disabled.</Body>;
  const choices = roster.filter((p) =>
    searchName(p.team + " " + (p.name || "") + " " + p.number).includes(
      searchName(query),
    ),
  );

  return (
    <Page>
      <Title>Player photos</Title>
      <ErrorText message={error} />
      <Field
        label={team || "Find a team, player or ID"}
        value={query}
        onChangeText={search}
      />
      {roster.some((row) => String(row.id) === query.trim()) && (
        <Button
          title={"Open player ID " + query.trim()}
          onPress={() => open(Number(query))}
        />
      )}
      {team ? (
        <Button
          secondary
          title="Change team"
          onPress={() => {
            setTeam("");
            search("");
          }}
        />
      ) : (
        <Choice
          options={Array.from(new Set(choices.map((p) => p.team)))}
          value=""
          onChange={(name) => {
            setTeam(name);
            search("");
          }}
        />
      )}
      {choices
        .filter((p) => p.team === team)
        .map((p) => (
          <Button
            key={p.id}
            secondary
            title={"#" + p.number + "  " + (p.name || "Unnamed player")}
            onPress={() => open(p.id)}
          />
        ))}
      {!choices.length && <Body muted>No players found.</Body>}
    </Page>
  );
}
