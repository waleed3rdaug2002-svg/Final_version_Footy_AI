import React, { useState, useEffect } from "react";
import { Image, Modal, Pressable, Text, FlatList } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { matchTeams, mediaUrl } from "./domain";
import {
  Body,
  Button,
  Card,
  ErrorText,
  Field,
  Heading,
  styles,
  colors,
} from "./ui";

// Share a single lookup across both kits and all clips awaiting confirmation.
export function useTeams(api, needed) {
  const [teams, setTeams] = useState([]);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!needed) return;
    let active = true;
    setError("");
    api
      .teams()
      .then((list) => {
        if (!active) return;
        setTeams(list);
        if (!list.length)
          setError("No teams with saved players are available.");
      })
      .catch((error) => {
        if (active) setError(error.message || "Could not load teams.");
      });
    return () => {
      active = false;
    };
  }, [api, needed, attempt]);
  return {
    teams,
    error,
    retry: () => setAttempt((n) => n + 1),
  };
}

export function KitTeams({
  candidates,
  base,
  lookup,
  selected,
  onSelect,
  busy,
}) {
  return (
    <>
      {lookup.error ? (
        <>
          <ErrorText message={lookup.error} />
          <Button secondary title="Reload teams" onPress={lookup.retry} />
        </>
      ) : (
        !lookup.teams.length && <Body>Loading teams…</Body>
      )}
      {candidates.map((candidate) => (
        <TeamPicker
          key={candidate.cluster_id}
          base={base}
          candidate={candidate}
          teams={lookup.teams}
          busy={busy}
          selected={selected[candidate.cluster_id]}
          excludeId={selected[candidate.cluster_id === 1 ? 2 : 1]?.team_id}
          onSelect={(team) => onSelect(candidate.cluster_id, team)}
        />
      ))}
    </>
  );
}
import { useSettings } from "./features";

export function TeamPicker({
  candidate,
  teams,
  busy,
  base,
  selected,
  excludeId,
  onSelect,
}) {
  const { flags } = useSettings();
  const [index, setIndex] = useState(0);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const images = candidate.sample_images?.length
    ? candidate.sample_images
    : [candidate.sample_image];

  return (
    <Card>
      <Heading>Kit {candidate.cluster_id}</Heading>
      <Image
        source={{
          uri: mediaUrl(base, images[index % images.length]),
        }}
        accessibilityLabel={`Player wearing kit ${candidate.cluster_id}, image ${(index % images.length) + 1} of ${images.length}`}
        resizeMode="contain"
        style={{
          width: "100%",
          height: 240,
          borderRadius: 10,
          backgroundColor: colors.background,
        }}
      />
      <Body muted>
        Player {(index % images.length) + 1} of {images.length}
      </Body>
      {flags.refresh_player_samples !== false && images.length > 1 && (
        <Button
          secondary
          title="Refresh player"
          onPress={() => setIndex((index + 1) % images.length)}
        />
      )}
      <Button
        secondary
        disabled={busy || !teams.length}
        title={selected?.team_name || "Choose team"}
        onPress={() => {
          setQuery("");
          setOpen(true);
        }}
      />
      <Modal
        visible={open}
        animationType="slide"
        onRequestClose={() => setOpen(false)}
      >
        <SafeAreaView
          style={[
            styles.page,
            {
              padding: 20,
              gap: 16,
            },
          ]}
        >
          <Heading>Choose team for kit {candidate.cluster_id}</Heading>
          <Field
            label="Search teams"
            value={query}
            onChangeText={setQuery}
            placeholder="Name, code or alias"
            autoFocus
          />
          <FlatList
            keyboardShouldPersistTaps="handled"
            data={matchTeams(teams, query, excludeId)}
            keyExtractor={(t) => String(t.team_id)}
            ListEmptyComponent={
              <Body>No team in the database matches this search.</Body>
            }
            renderItem={({ item }) => (
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  onSelect(item);
                  setOpen(false);
                }}
                style={[
                  styles.spread,
                  {
                    padding: 18,
                    borderBottomWidth: 1,
                    borderColor: colors.border,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.text,
                    {
                      flex: 1,
                    },
                  ]}
                >
                  {item.team_name}
                </Text>
                <Body muted>{item.short_code}</Body>
              </Pressable>
            )}
          />
          <Button secondary title="Close" onPress={() => setOpen(false)} />
        </SafeAreaView>
      </Modal>
    </Card>
  );
}
