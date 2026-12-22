export const fallbackFeatures = {
  visible_event_types: ["goal", "foul"],
  flags: {},
};

export function normalizeBaseUrl(value) {
  let raw = value.trim();
  if (!/^[a-z][a-z\d+.-]*:\/\//i.test(raw)) raw = `http://${raw}`;
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(
      "Enter a server address, for example http://192.168.1.20:8000.",
    );
  }
  if (
    !["http:", "https:"].includes(url.protocol) ||
    !url.hostname ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    !["", "/"].includes(url.pathname)
  ) {
    throw new Error(
      "Use an HTTP or HTTPS server address without a path, password, query, or fragment.",
    );
  }
  if (!url.port) url.port = "8000";
  return url.origin;
}

export function mediaUrl(base, value) {
  if (!value) return undefined;
  if (/^https?:\/\//i.test(value)) return value;
  if (!value.startsWith("/")) return undefined;
  return `${base}${value}`;
}

export function searchKey(value) {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function matchTeams(teams, query, excludeId) {
  const key = searchKey(query);
  const compactKey = key.replace(/ /g, "");
  return teams
    .filter((t) => t.team_id !== excludeId)
    .map((team) => {
      const name = searchKey(team.team_name);
      const spellings = [
        name,
        searchKey(team.short_code),
        ...(team.aliases || []).map(searchKey),
      ];
      const compact = spellings.map((s) => s.replace(/ /g, ""));
      const rank = !key
        ? 2
        : name.startsWith(key) || compact[0].startsWith(compactKey)
          ? 0
          : spellings.some(
                (s) =>
                  s.startsWith(key) ||
                  s.split(" ").some((w) => w.startsWith(key)),
              )
            ? 1
            : compact.some((s) => s.includes(compactKey))
              ? 2
              : 3;
      return {
        team,
        rank,
      };
    })
    .filter((t) => t.rank < 3)
    .sort(
      (a, b) =>
        a.rank - b.rank || a.team.team_name.localeCompare(b.team.team_name),
    )
    .map((t) => t.team);
}

export function clock(seconds) {
  if (seconds == null) return "—";
  const total = Math.max(0, Math.floor(seconds));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

export function label(type) {
  const s = type.replace(/_/g, " ");
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function cleanTeam(value) {
  return !value ||
    ["unknown", "unknown_team"].includes(value.toLowerCase().replace(/ /g, "_"))
    ? ""
    : value;
}

export function playerLabel(name, number) {
  return [number == null ? "" : `#${number}`, name || ""]
    .filter(Boolean)
    .join(" ");
}

export function scoreboard(summary) {
  // Derive from distinct stored events, including older analyses whose play
  // totals contained the broadcast score. Assisters must not add a goal.
  return summary.play.map((play) => ({
    team_name:
      summary.teams.find((t) => t.teamId === play.teamId)?.teamName ||
      "Team unavailable",
    score: summary.events.filter((event) => {
      if (event.eventType !== "goal") return false;
      const rows = summary.occurBy.filter(
        (row) => row.eventId === event.eventId,
      );
      const primary = rows.find((row) => row.role === "scorer") || rows[0];
      const teamName = event.teamName || primary?.teamName;
      return (
        teamName ===
        summary.teams.find((t) => t.teamId === play.teamId)?.teamName
      );
    }).length,
  }));
}

function foulTitle(name, number) {
  const player = playerLabel(name?.trim(), number);
  return player ? `Foul — ${player}` : "Fouler unknown";
}

export function clipEventTitle(event) {
  if (event.event !== "foul") return event.description || event.event;
  const fouler =
    event.actors?.find((actor) => actor.role === "fouler") ??
    (event.scorer?.role === "fouler" ? event.scorer : undefined);
  return foulTitle(fouler?.player_name, fouler?.jersey_number);
}

export function highlightTitle(clip, events = []) {
  if (clip.event_types.includes("foul")) {
    const linked = events.filter((event) => event.clip_url === clip.url);
    if (linked.some((event) => event.event === "foul"))
      return linked
        .map((event) =>
          event.event === "foul" ? clipEventTitle(event) : event.event,
        )
        .join(" · ");
  }
  return clip.event_types.join(" · ");
}

export function eventView(event, occurrences, features) {
  const rows = occurrences.filter((r) => r.eventId === event.eventId);
  const primary = rows[0];
  const team = cleanTeam(primary?.teamName ?? event.teamName);
  const name = primary?.detectedPlayerName ?? event.playerName;
  const number = primary?.detectedJerseyNo ?? event.jerseyNumber;
  const who = playerLabel(name, number);
  const partner = rows.find((r) =>
    ["receiver", "fouled"].includes(r.role || ""),
  );
  const other = playerLabel(
    partner?.detectedPlayerName,
    partner?.detectedJerseyNo,
  );
  let title = [label(event.eventType), team, who].filter(Boolean).join(" · ");
  if (event.eventType === "goal")
    title = `${team ? `${team} — ` : ""}${who || "Scorer unavailable"} scored`;
  if (["pass", "cross"].includes(event.eventType))
    title = `${team ? `${team} ` : ""}${label(event.eventType)}${features.flags.passer_name && (who || other) ? `: ${who || "unknown"} → ${other || "unknown"}` : ""}`;
  if (event.eventType === "foul") {
    const fouler = rows.find((row) => row.role === "fouler");
    // Hide the fouled player: the previous label appended ` on ${other}`.
    const actor = fouler ?? (!primary?.role ? primary : undefined);
    const useEventIdentity = !primary || actor === primary;
    title = features.flags.fouler_name
      ? foulTitle(
          actor?.detectedPlayerName ??
            (useEventIdentity ? event.playerName : undefined),
          actor?.detectedJerseyNo ??
            (useEventIdentity ? event.jerseyNumber : undefined),
        )
      : "Foul";
  }
  return {
    title,
    rows,
    time: primary?.startTime ?? event.timeSec,
    type: event.eventType,
  };
}

export function visibleEvents(summary, features) {
  return summary.events.filter((e) =>
    features.visible_event_types.includes(e.eventType.trim().toLowerCase()),
  );
}

export function chronological(matches) {
  return [...matches].sort(
    (a, b) =>
      (Date.parse(b.matchDate) || 0) - (Date.parse(a.matchDate) || 0) ||
      b.matchId - a.matchId,
  );
}
