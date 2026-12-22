import { useTransfer } from "./Transfer";
import { Lineup } from "./Lineup";
import { useSettings } from "./features";
import React, { useEffect, useState } from "react";
import { View } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as DocumentPicker from "expo-document-picker";
import { ApiError } from "./api";
import { clipEventTitle, highlightTitle, clock, mediaUrl } from "./domain";
import {
  Page,
  Title,
  Heading,
  Body,
  Card,
  Button,
  ErrorText,
  Score,
  colors,
} from "./ui";
import { KitTeams, useTeams } from "./TeamPicker";
import { VideoCard } from "./VideoCard";
import { WrittenMatchSummary } from "./WrittenMatchSummary";

export function BatchScreen({
  initialClips,
  initialFixture,
  api,
  user,
  onClose,
  onSummary,
}) {
  const { flags } = useSettings();
  const transfer = useTransfer();
  const [fixture, setFixture] = useState(initialFixture);
  const key = `footy.batch:${api.base}:${user.userId}`;
  const [id, setId] = useState(null);
  const [batch, setBatch] = useState(null);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [selections, setSelections] = useState({});
  const lookup = useTeams(
    api,
    !!batch?.clips.some(
      (c) => !c.excluded && c.status === "awaiting_team_confirmation",
    ),
  );
  const [selectedClip, setSelectedClip] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [assets, setAssets] = useState(initialClips);

  useEffect(() => {
    if (initialClips.length) {
      setReady(true);
      return;
    }
    AsyncStorage.getItem(key)
      .then((v) => {
        setId(v);
        setReady(true);
      })
      .catch((e) => {
        setError(e.message);
        setReady(true);
      });
  }, [key]);

  useEffect(() => {
    if (!id) return;
    let alive = true;
    let timer;
    const poll = async () => {
      try {
        const b = await api.request(`/api/batches/${id}`);
        if (!alive) return;
        setBatch(b);
        if (
          !b.sequential &&
          b.status === "processing" &&
          b.clips.some((c) => !c.excluded) &&
          b.clips.every(
            (c) => c.excluded || (c.status === "completed" && c.clock_checked),
          )
        ) {
          await api.post(`/api/batches/${id}/finish`, {});
        }
      } catch (e) {
        if (!alive) return;
        if (e instanceof ApiError && e.status === 404) {
          await AsyncStorage.removeItem(key);
          if (!alive) return;
          setId(null);
          setBatch(null);
          setError("This batch is unavailable. Select your clips again.");
          return;
        }
        setError(e.message);
      } finally {
        if (alive) timer = setTimeout(poll, 2500);
      }
    };
    poll();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [id, api, key]);

  async function run(fn) {
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function upload(batchId, clipId, asset) {
    const job = await api.submitFile(asset, user.userId);
    await api.post(`/api/batches/${batchId}/clips/${clipId}/attach`, {
      job_id: job.job_id,
    });
  }

  async function choose() {
    const picked = await DocumentPicker.getDocumentAsync({
      type: "video/*",
      multiple: true,
      copyToCacheDirectory: true,
      base64: false,
    });
    if (picked.canceled) return;
    if (assets.length + picked.assets.length > 50)
      throw new Error("Choose at most 50 clips per match.");
    const selected = [...assets, ...picked.assets];
    setAssets(selected);
    if (selected.length >= 2) {
      // Release the picker so kit confirmation is available while later files upload.
      void submitClips(selected).catch((e) => setError(e.message));
    }
  }

  async function submitClips(selected) {
    const signal = transfer.start();
    setUploading(true);
    try {
      const b = await api.post("/api/batches", {
        user_id: user.userId,
        names: selected.map((a) => a.name),
        sequential: true,
        fixture_id: fixture || null,
      });
      if (!b.sequential)
        throw new Error(
          "Restart the updated Footy AI backend to use the match queue.",
        );
      await AsyncStorage.setItem(key, b.id);
      setId(b.id);
      setBatch(b);
      for (const clip of b.clips) {
        if (signal.aborted) break;
        const asset = selected[clip.upload_index];
        try {
          await api.submitFile(
            asset,
            user.userId,
            `/api/batches/${b.id}/clips/${clip.id}/upload`,
            "",
            {
              signal,
              onProgress: transfer.report(asset.name),
            },
          );
        } catch (e) {
          if (signal.aborted) {
            setError(
              "Upload canceled. Already submitted clips continue processing.",
            );
            break;
          }
          setError(`${asset.name}: ${e.message}`);
        }
      }
      setAssets([]);
    } finally {
      transfer.finish();
      setUploading(false);
    }
  }
  if (batch?.sequential) {
    const included = batch.clips.filter((c) => !c.excluded);
    const selectionOrder = [...included].sort(
      (a, b) => a.upload_index - b.upload_index,
    );
    const active = selectionOrder.find((c) => c.status !== "completed");
    const finished = included.filter(
      (c) => c.status === "completed" && c.result,
    );
    const results = finished.map((c) => c.result);
    const scores = new Map();
    for (const result of results) {
      for (const team of result.score_sheet)
        scores.set(
          team.team_name,
          (scores.get(team.team_name) || 0) + team.score,
        );
    }
    const queued = active
      ? selectionOrder.slice(selectionOrder.indexOf(active) + 1)
      : [];
    const refTeams = (active && selections[active.id]) || {};
    const finishedBatch = batch.status === "completed";
    const position = finished.length + 1;
    const queueLabel = queued.length + " in queue";
    const footer = !included.length
      ? "No included videos"
      : active
        ? (active.status === "failed"
            ? "Paused at video "
            : "Processing video ") +
          position +
          " of " +
          included.length +
          " · " +
          queueLabel
        : finishedBatch
          ? included.length + " of " + included.length + " videos complete"
          : batch.status === "combine_failed"
            ? "Master reel needs attention"
            : "Preparing master reel…";
    async function resumeUpload(clip) {
      const picked = await DocumentPicker.getDocumentAsync({
        type: "video/*",
        copyToCacheDirectory: true,
      });
      if (!picked.canceled)
        await api.submitFile(
          picked.assets[0],
          user.userId,
          `/api/batches/${batch.id}/clips/${clip.id}/upload`,
        );
    }
    return (
      <View style={{ flex: 1 }}>
        <Page key={results.length ? "highlights" : "queue"}>
          <Title>{results.length ? "Match highlights" : "Match clips"}</Title>
          <ErrorText message={error || batch.error || ""} />
          {transfer.controls}
          {results.length > 0 && (
            <>
              <Score
                scores={Array.from(scores, ([team_name, score]) => ({
                  team_name,
                  score,
                }))}
              />
              {flags.master_highlights !== false && (
                <>
                  <Heading>Master highlight reel</Heading>
                  {finishedBatch ? (
                    batch.reel ? (
                      <VideoCard
                        url={mediaUrl(api.base, batch.reel)}
                        title="Combined match highlights"
                      />
                    ) : (
                      <Body>No event highlights were detected.</Body>
                    )
                  ) : (
                    <Body muted>
                      {batch.status === "combining"
                        ? "Combining all event highlights…"
                        : "Available after all videos have been processed."}
                    </Body>
                  )}
                </>
              )}
              {batch.status === "combine_failed" && (
                <Button
                  title="Resume master reel"
                  onPress={() =>
                    run(() => api.post(`/api/batches/${batch.id}/finish`, {}))
                  }
                />
              )}
              <WrittenMatchSummary
                key={batch.match_id || finished.map((c) => c.id).join(",")}
                buttonOnly
                api={api}
                path={`/api/batches/${batch.id}`}
                types={results.flatMap((result) =>
                  result.events.map((e) => e.event),
                )}
              />
              <Heading>Event highlights</Heading>
              {finished.map((c) => (
                <React.Fragment key={c.id}>
                  <Body muted>
                    {c.name}
                    {c.clock != null ? " · Match clock " + clock(c.clock) : ""}
                  </Body>
                  {c.result.events.map((event, i) => (
                    <Body key={i}>{clipEventTitle(event)}</Body>
                  ))}
                  {c.result.clips.map((h) => (
                    <VideoCard
                      key={h.url}
                      url={mediaUrl(api.base, h.url)}
                      title={highlightTitle(h, c.result.events)}
                      detail={
                        clock(h.start_seconds) + "–" + clock(h.end_seconds)
                      }
                    />
                  ))}
                  {!c.result.events.length && (
                    <Body muted>No events detected.</Body>
                  )}
                </React.Fragment>
              ))}
            </>
          )}
          {flags.master_highlights !== false && !results.length && (
            <Body muted>
              Master highlight reel available after all videos have been
              processed.
            </Body>
          )}
          {active && (
            <Card>
              <Heading>{active.name}</Heading>
              <Body>
                {active.status === "pending"
                  ? "Waiting for upload"
                  : active.stage || active.status}{" "}
                · {active.progress_percent || 0}%
              </Body>
              <ErrorText message={active.error || ""} />
              {active.status === "awaiting_team_confirmation" && (
                <>
                  <Body muted>
                    Choose the teams once. These kits will be used for every
                    clip in this match.
                  </Body>
                  <KitTeams
                    candidates={active.team_candidates || []}
                    base={api.base}
                    lookup={lookup}
                    selected={refTeams || {}}
                    busy={busy}
                    onSelect={(kit, team) =>
                      setSelections((old) => ({
                        ...old,
                        [active.id]: {
                          ...old[active.id],
                          [kit]: team,
                        },
                      }))
                    }
                  />
                  <Button
                    title="Confirm teams"
                    disabled={
                      busy ||
                      !refTeams?.[1] ||
                      !refTeams?.[2] ||
                      refTeams[1].team_id === refTeams[2].team_id
                    }
                    onPress={() =>
                      run(async () => {
                        await api.confirm(
                          active.job_id,
                          refTeams[1],
                          refTeams[2],
                        );
                      })
                    }
                  />
                </>
              )}
              {!uploading && ["pending", "failed"].includes(active.status) && (
                <>
                  <Button
                    secondary
                    title="Exclude this clip"
                    disabled={busy}
                    onPress={() =>
                      run(async () => {
                        await api.post(
                          "/api/batches/" +
                            batch.id +
                            "/clips/" +
                            active.id +
                            "/exclude",
                          {},
                        );
                      })
                    }
                  />
                  <Button
                    title="Select video again"
                    disabled={busy}
                    onPress={() => run(() => resumeUpload(active))}
                  />
                </>
              )}
            </Card>
          )}
          {queued.length > 0 && (
            <Card>
              <Heading>{queueLabel}</Heading>
              {queued.map((c) => (
                <Body key={c.id}>{c.name}</Body>
              ))}
            </Card>
          )}
          {finishedBatch && batch.match_id && (
            <Button
              title="Open match summary"
              onPress={() => onSummary(batch.match_id)}
            />
          )}
          {(finishedBatch || !included.length) && (
            <Button
              secondary
              title="New match clips"
              onPress={() =>
                run(async () => {
                  await AsyncStorage.removeItem(key);
                  setId(null);
                  setBatch(null);
                  setSelections({});
                })
              }
            />
          )}
          <Button secondary title="Back" onPress={onClose} />
        </Page>
        <View
          accessibilityLiveRegion="polite"
          style={{
            padding: 12,
            backgroundColor: colors.pale,
            borderTopWidth: 1,
            borderColor: colors.border,
          }}
        >
          <Body>{footer}</Body>
        </View>
      </View>
    );
  }
  const selected = batch?.clips.find(
    (c) => c.id === selectedClip && !c.excluded,
  );
  if (batch && selected?.result) {
    const result = selected.result;
    return (
      <Page>
        <Button
          secondary
          title="Back to match clips"
          onPress={() => setSelectedClip(null)}
        />
        <Title>{selected.name}</Title>
        <Score scores={result.score_sheet} />
        <WrittenMatchSummary
          key={selected.id}
          api={api}
          path={`/api/batches/${batch.id}/clips/${selected.id}`}
          types={result.events.map((e) => e.event)}
        />
        <Heading>Match Events</Heading>
        {result.events.map((e, j) => (
          <Body key={j}>{clipEventTitle(e)}</Body>
        ))}
        {result.clips.map((h, j) => (
          <VideoCard
            key={j}
            url={mediaUrl(api.base, h.url)}
            title={highlightTitle(h, result.events)}
            detail={`${clock(h.start_seconds)}–${clock(h.end_seconds)}`}
          />
        ))}
      </Page>
    );
  }

  return (
    <Page>
      <Title>Match clips</Title>
      <ErrorText message={error} />
      {!id && ready && (
        <>
          <Lineup api={api} id={fixture} select={setFixture} />
          <Body muted>
            Select two or more clips from the same match. You can add them one
            at a time.
          </Body>
          {assets.map((asset, i) => (
            <Card key={i}>
              <Body>{asset.name}</Body>
              {/* <Button secondary title="Remove clip" disabled={busy} onPress={()=>setAssets(list=>list.filter((_,index)=>i!==index))}/> */}
            </Card>
          ))}
          <Button
            title={assets.length ? "Add more clips" : "Select match videos"}
            disabled={busy || uploading}
            onPress={() => run(choose)}
          />
          {assets.length > 0 && (
            <Button
              title={`Upload ${assets.length} ${assets.length === 1 ? "clip" : "clips"}`}
              disabled={busy || uploading || assets.length < 2}
              onPress={() => {
                setError("");
                submitClips(assets).catch((e) => setError(e.message));
              }}
            />
          )}
        </>
      )}
      {batch && (
        <>
          <Heading>Chosen clip order</Heading>
          <Body muted>
            Readable match clocks first. Clips without a readable clock follow
            in upload order. Order updates while clocks are read.
          </Body>
          {batch.clips.map((c, i) => (
            <Card key={c.id}>
              <Heading>
                {i + 1}. {c.name}
              </Heading>
              <Body>
                {c.clock === null
                  ? c.clock_checked
                    ? "Clock unreadable — upload order"
                    : "Reading clock…"
                  : clock(c.clock)}
              </Body>
              <Body>
                {c.excluded
                  ? "Excluded"
                  : `${c.stage || c.status} · ${c.progress_percent || 0}%`}
              </Body>
              <ErrorText message={c.error || ""} />
              {!c.excluded && c.status === "awaiting_team_confirmation" && (
                <>
                  <KitTeams
                    candidates={c.team_candidates || []}
                    base={api.base}
                    lookup={lookup}
                    selected={selections[c.id] || {}}
                    busy={busy}
                    onSelect={(kit, team) =>
                      setSelections((old) => ({
                        ...old,
                        [c.id]: {
                          ...old[c.id],
                          [kit]: team,
                        },
                      }))
                    }
                  />
                  <Button
                    title="Confirm teams"
                    disabled={
                      busy ||
                      !selections[c.id]?.[1] ||
                      !selections[c.id]?.[2] ||
                      selections[c.id][1].team_id ===
                        selections[c.id][2].team_id
                    }
                    onPress={() =>
                      run(async () => {
                        const selected = selections[c.id];
                        await api.confirm(c.job_id, selected[1], selected[2]);
                      })
                    }
                  />
                </>
              )}
              {/*
               {!c.excluded&&['pending','failed'].includes(c.status)&&<><Button title="Retry clip upload" disabled={busy} onPress={()=>run(async()=>{const picked=await DocumentPicker.getDocumentAsync({type:'video/*',copyToCacheDirectory:true});if(!picked.canceled)await upload(batch.id,c.id,picked.assets[0])})}/><Button secondary title="Exclude clip" disabled={busy} onPress={()=>run(async()=>{await api.post(`/api/batches/${batch.id}/clips/${c.id}/exclude`,{})})}/></>}
               */}
              {c.result && !c.excluded && (
                <>
                  {/* <Button secondary title="Open this chunk’s full results" onPress={()=>setSelectedClip(c.id)}/> */}
                  <Score scores={c.result.score_sheet} />
                  {c.result.events.map((e, j) => (
                    <Body key={j}>{clipEventTitle(e)}</Body>
                  ))}
                  {c.result.clips.map((h, j) => (
                    <VideoCard
                      key={j}
                      url={mediaUrl(api.base, h.url)}
                      title={highlightTitle(h, c.result?.events)}
                      detail={`${clock(h.start_seconds)}–${clock(h.end_seconds)}`}
                    />
                  ))}
                </>
              )}
            </Card>
          ))}
          <ErrorText message={batch.error || ""} />
          {batch.clips.every((c) => c.excluded) && (
            <Button
              title="Select new match videos"
              disabled={busy}
              onPress={() =>
                run(async () => {
                  await AsyncStorage.removeItem(key);
                  setId(null);
                  setBatch(null);
                  setSelections({});
                })
              }
            />
          )}
          {batch.status === "combining" && (
            <Body>Combining main highlight…</Body>
          )}
          {batch.status !== "completed" && batch.status !== "combining" && (
            <Button
              title="Create combined main highlight"
              disabled={
                busy ||
                !batch.clips.some((c) => !c.excluded) ||
                batch.clips.some(
                  (c) =>
                    !c.excluded &&
                    (c.status !== "completed" || !c.clock_checked),
                )
              }
              onPress={() =>
                run(async () => {
                  await api.post(`/api/batches/${batch.id}/finish`, {});
                })
              }
            />
          )}
          {batch.status === "completed" && (
            <>
              {batch.reel ? (
                <VideoCard
                  url={mediaUrl(api.base, batch.reel)}
                  title="Combined main highlight"
                />
              ) : (
                <Body>No event highlights were detected.</Body>
              )}
              <Button
                title="Open match summary"
                onPress={() => onSummary(batch.match_id)}
              />
              <Button
                secondary
                title="New match clips"
                onPress={() =>
                  run(async () => {
                    await AsyncStorage.removeItem(key);
                    setId(null);
                    setBatch(null);
                  })
                }
              />
            </>
          )}
        </>
      )}
      <Button secondary title="Back" onPress={onClose} />
    </Page>
  );
}
