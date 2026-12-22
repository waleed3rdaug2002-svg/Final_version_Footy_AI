import React, { useState, useRef } from "react";
import { Body, Button, Card } from "./ui";

export function useTransfer() {
  const controller = useRef(null);
  const [progress, set] = useState("");

  function start() {
    const request = new AbortController();
    controller.current = request;
    return request.signal;
  }

  function report(name) {
    set("Uploading " + name);
    return (percent) => set("Uploading " + name + " · " + percent + "%");
  }

  function finish() {
    controller.current = null;
    set("");
  }
  const controls = progress ? (
    <Card>
      <Body>{progress}</Body>
      <Button
        secondary
        title="Cancel upload"
        onPress={() => controller.current?.abort()}
      />
    </Card>
  ) : null;
  return {
    start,
    report,
    finish,
    controls,
  };
}
