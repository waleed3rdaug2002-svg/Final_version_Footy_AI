import React, { useEffect, useState } from "react";
import * as DocumentPicker from "expo-document-picker";
import { Api, type ReferenceListing } from "./api";
import {
  Page,
  Title,
  Body,
  Card,
  Heading,
  Button,
  ErrorText,
  Loading,
} from "./ui";

export function ReferencesScreen({
  api,
  playerId,
}: {
  api: Api;
  playerId: number;
}) {
  const [listing, setListing] = useState<ReferenceListing | null>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  useEffect(() => {
    let alive = true;
    api
      .references(playerId)
      .then((v) => {
        if (alive) setListing(v);
      })
      .catch((e) => {
        if (alive) setError(e.message);
      });
    return () => {
      alive = false;
    };
  }, [api, playerId]);
  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await action();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Page>
      <Title>Player reference images</Title>
      <ErrorText message={error} />
      {!listing && !error && <Loading />}
      {listing && (
        <>
          <Heading>
            #{listing.jersey_no} {listing.name}
          </Heading>
          <Body>{listing.team}</Body>
          <Body muted>
            {listing.images.length} / {listing.max_images} images. Images are
            stored privately on the server and help identify this player in
            future analyses.
          </Body>
          <Button
            title={busy ? "Please wait…" : "Add reference images"}
            disabled={busy || listing.images.length >= listing.max_images}
            onPress={() =>
              run(async () => {
                const selection = await DocumentPicker.getDocumentAsync({
                  type: "image/*",
                  multiple: true,
                  copyToCacheDirectory: true,
                  base64: false,
                });
                if (selection.canceled) return;
                if (
                  selection.assets.length + listing.images.length >
                  listing.max_images
                )
                  throw new Error(
                    `A player can have at most ${listing.max_images} images.`,
                  );
                if (
                  selection.assets.some((a) => (a.size || 0) > 10 * 1024 ** 2)
                )
                  throw new Error("Each image must be 10 MB or smaller.");
                const result = await api.addReferences(
                  playerId,
                  selection.assets,
                );
                setListing(result);
                setMessage(
                  `${result.stored} images stored.${result.rejected.length ? ` No player found in: ${result.rejected.join(", ")}` : ""}`,
                );
              })
            }
          />
          {listing.images.map((id, i) => (
            <Card key={id}>
              <Body>Reference image {i + 1}</Body>
              <Button
                secondary
                title="Remove reference image"
                disabled={busy}
                onPress={() =>
                  run(async () => {
                    await api.deleteReference(playerId, id);
                    setListing(await api.references(playerId));
                  })
                }
              />
            </Card>
          ))}
        </>
      )}
      {message && <Body>{message}</Body>}
    </Page>
  );
}
