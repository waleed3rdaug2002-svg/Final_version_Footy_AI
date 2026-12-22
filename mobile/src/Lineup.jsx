import React, { useState, useEffect } from "react";
import { Choice } from "./Choice";
import { Body, ErrorText } from "./ui";

export function Lineup({ api, id, select }) {
  const [options, set] = useState([]);
  const [error, setError] = useState("");

  useEffect(() => {
    api
      .request("/api/processing/lineups")
      .then(set)
      .catch((e) => setError(e.message));
  }, [api]);
  if (!options.length) return <ErrorText message={error} />;

  return (
    <>
      <Body>Match lineup</Body>
      <Choice
        value={options.find((o) => o.id === id)?.label || "Automatic"}
        options={["Automatic", ...options.map((o) => o.label)]}
        onChange={(label) =>
          select(options.find((o) => o.label === label)?.id || "")
        }
      />
    </>
  );
}
