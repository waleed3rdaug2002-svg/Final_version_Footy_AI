import React, { useState } from "react";
import { Image, Modal, Pressable, Text, View, FlatList } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { type Team, type Candidate, matchTeams, mediaUrl } from "./domain";
import { Body, Button, Card, Field, Heading, styles, colors } from "./ui";

// Dropdown and Another player controls retained below, disabled by request.
export function TeamNameInput({ candidate, base, name, onChange }: {
  candidate: Candidate;
  base: string;
  name: string;
  onChange: (name: string) => void;
}) {
  const [index, setIndex] = useState(0);
  const images = candidate.sample_images?.length ? candidate.sample_images : [candidate.sample_image];
  const sample = images[index % images.length];
  return (
    <Card>
      <Heading>Kit {candidate.cluster_id}</Heading>
      <Image
        source={{ uri: mediaUrl(base, sample) }}
        accessibilityLabel={`Player wearing kit ${candidate.cluster_id}`}
        resizeMode="contain"
        style={{ width: "100%", height: 240, borderRadius: 10, backgroundColor: colors.background }}
      />
      {images.length > 1 && <Button secondary title="Refresh player"
        onPress={() => setIndex((value) => (value + 1) % images.length)} />}
      <Field
        label={`Team name for kit ${candidate.cluster_id}`}
        value={name}
        onChangeText={onChange}
        placeholder="Type the team name"
        autoCapitalize="words"
        autoCorrect={false}
        maxLength={100}
      />
    </Card>
  );
}

/*
export function TeamPicker({
  candidate,
  teams,
  base,
  selected,
  excludeId,
  onSelect,
}: {
  candidate: Candidate;
  teams: Team[];
  base: string;
  selected?: Team;
  excludeId?: number;
  onSelect: (t: Team) => void;
}) {
  const [index, setIndex] = useState(0),
    [open, setOpen] = useState(false),
    [query, setQuery] = useState("");
  const images = candidate.sample_images?.length
    ? candidate.sample_images
    : [candidate.sample_image];
  return (
    <Card>
      <Heading>Kit {candidate.cluster_id}</Heading>
      <Image
        source={{ uri: mediaUrl(base, images[index]) }}
        accessibilityLabel={`Player wearing kit ${candidate.cluster_id}, image ${index + 1} of ${images.length}`}
        resizeMode="contain"
        style={{
          width: "100%",
          height: 240,
          borderRadius: 10,
          backgroundColor: colors.background,
        }}
      />
      <Body muted>
        Player {index + 1} of {images.length}
      </Body>
      {images.length > 1 && (
        <Button
          secondary
          title="↻ Another player"
          onPress={() => setIndex((index + 1) % images.length)}
        />
      )}
      <Button
        secondary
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
        <SafeAreaView style={[styles.page, { padding: 20, gap: 16 }]}>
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
                <Text style={[styles.text, { flex: 1 }]}>{item.team_name}</Text>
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
*/
