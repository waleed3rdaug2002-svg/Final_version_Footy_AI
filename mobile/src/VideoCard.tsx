import React, { useState } from "react";
import { Platform, View, Linking } from "react-native";
import { useVideoPlayer, VideoView } from "expo-video";
import { useEvent } from "expo";
import * as FileSystem from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";
import { Body, Button, Card, ErrorText, Heading } from "./ui";

function Player({ url }: { url: string }) {
  const player = useVideoPlayer(url, (instance) => {
    instance.loop = false;
    instance.play();
  });
  const { status, error } = useEvent(player, "statusChange", {
    status: player.status,
  });
  return (
    <>
      <VideoView
        player={player}
        nativeControls
        fullscreenOptions={{ enable: true }}
        contentFit="contain"
        style={{
          width: "100%",
          aspectRatio: 16 / 9,
          backgroundColor: "#121212",
          borderRadius: 10,
        }}
      />
      <ErrorText
        message={
          status === "error"
            ? error?.message || "Unable to play this clip."
            : undefined
        }
      />
    </>
  );
}
export function VideoCard({
  url,
  title,
  detail,
  playLabel = "▶ Play highlight",
}: {
  url: string;
  title: string;
  detail?: string;
  playLabel?: string;
}) {
  const [playing, setPlaying] = useState(false),
    [error, setError] = useState(""),
    [saving, setSaving] = useState(false);
  async function download() {
    setError("");
    setSaving(true);
    try {
      if (Platform.OS === "web") {
        await Linking.openURL(url);
        return;
      }
      if (!FileSystem.cacheDirectory)
        throw new Error("The download folder is unavailable.");
      const file = await FileSystem.downloadAsync(
        url,
        `${FileSystem.cacheDirectory}${Date.now()}-${url.split("/").pop() || "highlight.mp4"}`,
      );
      try {
        await Sharing.shareAsync(file.uri, {
          mimeType: "video/mp4",
          dialogTitle: "Save or share highlight",
        });
      } finally {
        await FileSystem.deleteAsync(file.uri, { idempotent: true });
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }
  return (
    <Card>
      <Heading>{title}</Heading>
      {detail && <Body muted>{detail}</Body>}
      {playing ? (
        <Player url={url} />
      ) : (
        <View
          style={{
            aspectRatio: 16 / 9,
            backgroundColor: "#121212",
            justifyContent: "center",
            padding: 35,
            borderRadius: 10,
          }}
        >
          <Button title={playLabel} onPress={() => setPlaying(true)} />
        </View>
      )}
      {/* Download/share disabled at the user's request; handler retained above.
      <Button
        secondary
        title={saving ? "Downloading…" : "Download / share"}
        disabled={saving}
        onPress={download}
      />
      <ErrorText message={error} />
      */}
    </Card>
  );
}
