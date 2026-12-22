import React, { useEffect, useRef, useState } from "react";
import { Text, View } from "react-native";
import { useSettings } from "./features";
import { Body, Button, Card, colors, ErrorText, styles } from "./ui";

export function WrittenMatchSummary({
  api,
  path,
  types,
  location = undefined,
  team = "",
  buttonOnly = false,
}) {
  const active = useRef(null);
  const [writing, setWriting] = useState(false);
  const [paragraph, setParagraph] = useState("");
  const [error, setError] = useState("");
  const { flags } = useSettings();
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const request = new AbortController();
    setParagraph("");
    setError("");
    setWriting(false);
    const load = !!flags.save_written_summary && !path.includes("/clips/");
    setLoading(load);
    if (load)
      api
        .request(path + "/written-summary?team=" + encodeURIComponent(team), {
          signal: request.signal,
        })
        .then((saved) => {
          if (!request.signal.aborted) setParagraph(saved.summary || "");
        })
        .catch((e) => {
          if (!request.signal.aborted) setError(e.message);
        })
        .finally(() => {
          if (!request.signal.aborted) setLoading(false);
        });
    return () => {
      request.abort();
      active.current?.abort();
      active.current = null;
    };
  }, [api, path, team, flags.save_written_summary]);

  async function generate() {
    if (active.current) return;
    const request = new AbortController();
    active.current = request;
    setWriting(true);
    setError("");
    try {
      const { summary } = await api.writtenSummary(path, request.signal, team);
      if (typeof summary !== "string" || !summary.trim())
        throw new Error(
          "The backend returned an empty summary. Please try again.",
        );
      if (!request.signal.aborted) setParagraph(summary.trim());
    } catch (e) {
      if (!request.signal.aborted) setError(e.message);
    } finally {
      if (!request.signal.aborted) setWriting(false);
      if (active.current === request) active.current = null;
    }
  }
  const count = (type) => types.filter((value) => value === type).length;
  const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
  const goals = count("goal");
  const fouls = count("foul");
  const controls = (
    <>
      {(writing || !!paragraph) && (
        <View accessibilityLiveRegion="polite">
          {writing && <Body>Writing the match summary…</Body>}
          {!!paragraph && <Body>{paragraph}</Body>}
        </View>
      )}
      <ErrorText message={error} />
      {!loading && (
        <Button
          title={
            paragraph
              ? "Regenerate written summary"
              : error
                ? "Retry written summary"
                : "Generate written summary"
          }
          disabled={writing}
          onPress={generate}
        />
      )}
    </>
  );
  if (buttonOnly) return controls;

  return (
    <>
      <Card
        style={{
          backgroundColor: "#F1FBF5",
          borderColor: "#BCEECF",
        }}
      >
        <Text
          accessibilityRole="header"
          style={[
            styles.buttonText,
            {
              textAlign: "left",
              color: colors.primary,
              letterSpacing: 1,
            },
          ]}
        >
          ☆ CLIP SUMMARY
        </Text>
        <Body>
          AI detected {plural(types.length, "event")}, including{" "}
          {plural(goals, "goal")} and {plural(fouls, "foul")}.
          {location ? ` Match location: ${location}.` : ""}
        </Body>
        {controls}
      </Card>
      <View style={{ gap: 6 }}>
        <Text
          accessibilityRole="header"
          style={[
            styles.muted,
            {
              letterSpacing: 2,
            },
          ]}
        >
          KEY METRICS
        </Text>
        <View style={styles.spread}>
          <Body>{plural(goals, "goal")}</Body>
          <Body>{plural(fouls, "foul")}</Body>
        </View>
        <View
          style={{
            height: 6,
            borderRadius: 3,
            overflow: "hidden",
            backgroundColor: colors.border,
          }}
        >
          <View
            style={{
              flex: 1,
              width: `${(100 * goals) / Math.max(1, goals + fouls)}%`,
              backgroundColor: colors.primary,
            }}
          />
        </View>
        <Body muted>Total events: {types.length}</Body>
      </View>
    </>
  );
}
