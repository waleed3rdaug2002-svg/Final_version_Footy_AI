import React, { useEffect, useRef, useState } from "react";
import { Image, View } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as DocumentPicker from "expo-document-picker";
import { Api, ApiError } from "./api";
import {
  type Job,
  type User,
  type JobResult,
  clock,
  mediaUrl,
  playerLabel,
} from "./domain";
import { TeamNameInput } from "./TeamPicker";
import { BatchScreen } from "./BatchScreen";
import { VideoCard } from "./VideoCard";
import {
  Page,
  Title,
  Body,
  Card,
  Heading,
  Field,
  Button,
  ErrorText,
  Loading,
  Score,
  styles,
  colors,
} from "./ui";

export function UploadScreen({
  api,
  user,
  onSummary,
}: {
  api: Api;
  user: User;
  onSummary: (id: number) => void;
}) {
  const key = `footy.activeJob:${api.base}:${user.userId}`;
  const [batchMode, setBatchMode] = useState(false);
  useEffect(() => {
    let alive = true;
    AsyncStorage.getItem(`footy.batch:${api.base}:${user.userId}`).then(id => {
      if (alive && id) setBatchMode(true);
    }).catch(() => {});
    return () => { alive = false; };
  }, [api.base, user.userId]);
  const [ready, setReady] = useState(false),
    [asset, setAsset] = useState<DocumentPicker.DocumentPickerAsset | null>(
      null,
    ),
    [url, setUrl] = useState(""),
    [source, setSource] = useState<"file" | "url">("file");
  const [jobId, setJobId] = useState<string | null>(null),
    [job, setJob] = useState<Job | null>(null),
    [selected, setSelected] = useState<Record<number, string>>({}),
    [result, setResult] = useState<JobResult | null>(null);
  const [busy, setBusy] = useState(false),
    [matchDate, setMatchDate] = useState(""),
    [error, setError] = useState(""),
    [retry, setRetry] = useState(0);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    let alive = true;
    AsyncStorage.getItem(key)
      .then((id) => {
        if (alive) {
          setJobId(id);
          setReady(true);
        }
      })
      .catch((e) => {
        if (alive) {
          setError(e.message);
          setReady(true);
        }
      });
    return () => {
      alive = false;
      mounted.current = false;
    };
  }, [key]);
  useEffect(() => {
    if (!jobId) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const snapshot = await api.status(jobId!);
        if (!alive) return;
        setJob(snapshot);
        setError("");
        if (snapshot.status === "awaiting_team_confirmation") {
          // Team dropdown lookup disabled: names are entered beside kit images.
          return;
        }
        if (snapshot.status === "completed") {
          const payload = await api.result(jobId!);
          await AsyncStorage.removeItem(key);
          if (alive) setResult(payload.result);
          return;
        }
        if (snapshot.status === "failed") {
          await AsyncStorage.removeItem(key);
          setError(snapshot.error || "Video processing failed.");
          return;
        }
        timer = setTimeout(poll, 2000);
      } catch (e) {
        if (alive && e instanceof ApiError && e.status === 404) {
          await AsyncStorage.removeItem(key);
          if (alive) {
            setJobId(null);
            setJob(null);
            setSelected({});
            setError("The previous analysis session expired. Upload your video again.");
          }
          return;
        }
        if (alive) setError((e as Error).message);
      }
    }
    poll();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [api, jobId, retry]);
  async function run(action: () => Promise<void>) {
    setError("");
    setBusy(true);
    try {
      await action();
    } catch (e) {
      if (mounted.current) setError((e as Error).message);
    } finally {
      if (mounted.current) setBusy(false);
    }
  }
  async function submit() {
    await run(async () => {
      if (source === "file" && !asset)
        throw new Error("Select a match video first.");
      if (source === "url" && !/^https?:\/\//i.test(url.trim()))
        throw new Error("Enter a direct HTTP or HTTPS video URL.");
      const created =
        source === "file"
          ? await api.submitFile(asset!, user.userId)
          : await api.submitUrl(url.trim(), user.userId);
      await AsyncStorage.setItem(key, created.job_id);
      if (mounted.current) {
        setJob(created);
        setJobId(created.job_id);
      }
    });
  }
  async function reset() {
    await AsyncStorage.removeItem(key);
    setJobId(null);
    setJob(null);
    setResult(null);
    setSelected({});
    setAsset(null);
    setUrl("");
    setError("");
  }
  if (batchMode) return <BatchScreen api={api} user={user} onClose={() => setBatchMode(false)} onSummary={onSummary} />;
  if (!ready) return <Loading />;
  if (result)
    return (
      <Page>
        <Title>Analysis complete</Title>
        <Score scores={result.score_sheet} />
        <Button
          title="Open match summary"
          onPress={() =>
            onSummary(result.match_id || result.db_response!.matchId)
          }
        />
        {/* Goals & players section hidden at the user's request.
        <Heading>Goals & players</Heading>
        {!result.players.length && (
          <Body muted>
            No confirmed scorer identities were found. Uncertain shirt details
            have not been guessed.
          </Body>
        )}
        {result.players.map((p, i) => (
          <Card key={i}>
            <View style={styles.row}>
              {p.player_image && (
                <Image
                  source={{ uri: mediaUrl(api.base, p.player_image) }}
                  accessibilityLabel="Detected scorer"
                  style={{ width: 64, height: 80, borderRadius: 8 }}
                />
              )}
              <View style={{ flex: 1, gap: 5 }}>
                <Heading>
                  {playerLabel(p.player_name, p.jersey_number) ||
                    "Name not confirmed"}
                </Heading>
                <Body muted>
                  {p.team_name || "Team unavailable"} · {clock(p.time_seconds)}
                </Body>
                {p.assister && (
                  <Body>
                    Assist:{" "}
                    {playerLabel(
                      p.assister.player_name,
                      p.assister.jersey_number,
                    ) || "Name not confirmed"}
                  </Body>
                )}
              </View>
            </View>
          </Card>
        ))}
        */}
        <Heading>Original video</Heading>
        {result.original_video_url ? (
          <VideoCard
            url={mediaUrl(api.base, result.original_video_url)!}
            title="Original match video"
            playLabel="▶ Play original video"
          />
        ) : <Body muted>The original video is unavailable for this analysis.</Body>}
        <Heading>Highlights</Heading>
        {result.reel?.url && (
          <VideoCard
            url={mediaUrl(api.base, result.reel.url)!}
            title="Match highlight reel"
          />
        )}
        {result.clips.map((clip, i) => (
          <VideoCard
            key={i}
            url={mediaUrl(api.base, clip.url)!}
            title={clip.event_types.join(" · ")}
            detail={`${clock(clip.start_seconds)}–${clock(clip.end_seconds)}`}
          />
        ))}
        {!result.clips.length && (
          <Body muted>No highlight clips were cut for this match.</Body>
        )}
        {/* Another-analysis control disabled at the user's request.
        <Button
          secondary
          title="Analyse another match"
          onPress={() => run(reset)}
        />
        */}
      </Page>
    );
  if (jobId)
    return (
      <Page>
        <Title>
          {job?.status === "awaiting_team_confirmation"
            ? "Which team is each kit?"
            : "Video analysis"}
        </Title>
        {job?.status === "awaiting_team_confirmation" ? (
          <>
            <Body muted>
              Look at each player image and type the name of the team wearing
              that kit.
            </Body>
            {(job.team_candidates || []).map((c) => (
              <TeamNameInput
                key={c.cluster_id}
                candidate={c}
                base={api.base}
                name={selected[c.cluster_id] || ""}
                onChange={(name) =>
                  setSelected((s) => ({ ...s, [c.cluster_id]: name }))
                }
              />
            ))}
            {/* Match-date input and help text hidden at the user's request.
            <Field label="Match date (optional, YYYY-MM-DD)"
              value={matchDate} onChangeText={setMatchDate} placeholder="YYYY-MM-DD"
              autoCapitalize="none" />
            <Body muted>
              For older footage, enter the match date to use its saved lineup.
              If no lineup is available for that date, player names may remain unidentified.
              Leave blank to use the current roster.
            </Body>
            */}
            <Button
              title={
                busy ? "Confirming teams…" : "Confirm teams & finish analysis"
              }
              disabled={busy || !selected[1]?.trim() || !selected[2]?.trim()}
              onPress={() =>
                run(async () => {
                  if (selected[1].trim().toLowerCase() === selected[2].trim().toLowerCase())
                    throw new Error("Enter a different team name for each kit.");
                  const day = matchDate.trim();
                  if (day && !/^\d{4}-\d{2}-\d{2}$/.test(day))
                    throw new Error("Enter the match date as YYYY-MM-DD.");
                  await api.confirmNames(jobId, selected[1], selected[2], day || undefined);
                  if (mounted.current) {
                    setJob({
                      ...job,
                      status: "queued",
                      stage: "Team names confirmed",
                      progress_percent: 14,
                    });
                    setRetry((n) => n + 1);
                  }
                })
              }
            />
          </>
        ) : (
          <Card>
            {job?.status !== "failed" && !error && (
              <Loading text={job?.stage || "Finding representative players"} />
            )}
            <Heading>{job?.stage || "Connecting to analysis"}</Heading>
            <View
              accessibilityRole="progressbar"
              accessibilityValue={{
                min: 0,
                max: 100,
                now: job?.progress_percent || 0,
              }}
              style={{
                height: 8,
                backgroundColor: colors.border,
                borderRadius: 4,
                overflow: "hidden",
              }}
            >
              <View
                style={{
                  height: 8,
                  width: `${Math.min(100, Math.max(0, job?.progress_percent || 0))}%`,
                  backgroundColor: colors.primary,
                }}
              />
            </View>
            <Body>{job?.progress_percent || 0}%</Body>
            <Body muted>
              We’re detecting events, reading shirts, and building the score
              sheet. Progress comes from the server.
            </Body>
          </Card>
        )}
        <ErrorText message={error} />
        {error && job?.status !== "failed" && (
          <Button
            title="Retry connection"
            onPress={() => setRetry((n) => n + 1)}
          />
        )}
        {/* Another-analysis control disabled at the user's request.
        <Button
          secondary
          title={
            job?.status === "failed"
              ? "Try another video"
              : "Start another analysis"
          }
          disabled={busy}
          onPress={() => run(reset)}
        />
        */}
        <Body muted>
          Leaving this screen does not cancel a running analysis.
        </Body>
      </Page>
    );
  return (
    <Page>
      <Title>New Analysis</Title>
      <Button secondary title="Upload multiple match clips" onPress={() => setBatchMode(true)} />
      <Heading>Upload your match video</Heading>
      <Body muted>
        Upload footage, confirm the teams from player images, then read the
        match summary.
      </Body>
      <View style={styles.row}>
        <View style={{ flex: 1 }}>
          <Button
            title="Upload file"
            secondary={source !== "file"}
            onPress={() => setSource("file")}
          />
        </View>
        <View style={{ flex: 1 }}>
          <Button
            title="Use video URL"
            secondary={source !== "url"}
            onPress={() => setSource("url")}
          />
        </View>
      </View>
      <Card>
        {source === "file" ? (
          <>
            <Heading>{asset?.name || "Choose a match video"}</Heading>
            <Body muted>
              {asset?.size
                ? `${(asset.size / 1024 ** 2).toFixed(1)} MB`
                : "MP4, MOV, AVI or MKV · Up to 2 GB"}
            </Body>
            <Button
              secondary
              title="Select video"
              disabled={busy}
              onPress={() =>
                run(async () => {
                  const picked = await DocumentPicker.getDocumentAsync({
                    type: ["video/*", "application/octet-stream"],
                    copyToCacheDirectory: true,
                    multiple: false,
                    base64: false,
                  });
                  if (!picked.canceled && mounted.current)
                    setAsset(picked.assets[0]);
                })
              }
            />
          </>
        ) : (
          <Field
            label="Direct video URL"
            value={url}
            onChangeText={setUrl}
            keyboardType="url"
            autoCapitalize="none"
            placeholder="https://example.com/match.mp4"
          />
        )}
        <ErrorText message={error} />
        <Button
          title={busy ? "Uploading video…" : "Detect the teams"}
          disabled={busy}
          onPress={submit}
        />
      </Card>
    </Page>
  );
}
