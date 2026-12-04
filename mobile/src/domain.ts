export interface User {
  userId: number;
  username: string;
  email: string;
}
export interface Team {
  team_id: number;
  team_name: string;
  short_code?: string;
  aliases?: string[];
}
export interface Candidate {
  cluster_id: number;
  sample_image: string;
  sample_images?: string[];
}
export interface Job {
  job_id: string;
  status: string;
  stage?: string;
  progress_percent?: number;
  error?: string;
  team_candidates?: Candidate[];
}
export interface MatchRecord {
  matchId: number;
  matchDate: string;
  location: string | null;
  status: string;
  userId?: number;
}
export interface Occurrence {
  eventId: number;
  role?: string;
  detectedPlayerName?: string | null;
  detectedJerseyNo?: number | null;
  teamName?: string | null;
  playerId?: number;
  startTime?: number;
  endTime?: number;
}
export interface MatchEvent {
  eventId: number;
  eventType: string;
  eventName?: string;
  description?: string;
  clipFileLocation?: string | null;
  timeSec?: number;
  clipStartSec?: number;
  clipEndSec?: number;
  teamName?: string | null;
  playerName?: string | null;
  jerseyNumber?: number | null;
}
export interface Summary {
  match: MatchRecord;
  teams: { teamId: number; teamName: string; primaryColor?: string }[];
  play: { playId: number; teamId: number; score: number }[];
  events: MatchEvent[];
  occurBy: Occurrence[];
  players: {
    playerId: number;
    name?: string;
    jerseyNo?: number;
    teamId?: number;
  }[];
  reelUrl?: string | null;
  originalVideoUrl?: string | null;
}
export interface Features {
  visible_event_types: string[];
  flags: Record<string, boolean>;
}
export const fallbackFeatures: Features = {
  visible_event_types: ["goal", "foul"],
  flags: {},
};
export interface JobResult {
  original_video_url?: string | null;
  match_id: number;
  db_response?: { matchId: number };
  score_sheet: { team_name: string; score: number }[];
  players: {
    team_name?: string;
    player_name?: string;
    jersey_number?: number;
    player_image?: string;
    time_seconds?: number;
    assister?: { player_name?: string; jersey_number?: number };
  }[];
  clips: {
    url: string;
    event_types: string[];
    start_seconds: number;
    end_seconds: number;
  }[];
  reel?: { url: string };
}

export function normalizeBaseUrl(value: string): string {
  let raw = value.trim();
  if (!/^[a-z][a-z\d+.-]*:\/\//i.test(raw)) raw = `http://${raw}`;
  let url: URL;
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
export function mediaUrl(base: string, value?: string | null) {
  if (!value) return undefined;
  if (/^https?:\/\//i.test(value)) return value;
  if (!value.startsWith("/")) return undefined;
  return `${base}${value}`;
}
export function searchKey(value: unknown): string {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}
export function matchTeams(
  teams: Team[],
  query: string,
  excludeId?: number,
): Team[] {
  const key = searchKey(query),
    compactKey = key.replace(/ /g, "");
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
      return { team, rank };
    })
    .filter((t) => t.rank < 3)
    .sort(
      (a, b) =>
        a.rank - b.rank || a.team.team_name.localeCompare(b.team.team_name),
    )
    .map((t) => t.team);
}
export function clock(seconds?: number | null) {
  if (seconds == null) return "—";
  const total = Math.max(0, Math.floor(seconds));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}
export function label(type: string) {
  const s = type.replace(/_/g, " ");
  return s.charAt(0).toUpperCase() + s.slice(1);
}
export function cleanTeam(value?: string | null) {
  return !value ||
    ["unknown", "unknown_team"].includes(value.toLowerCase().replace(/ /g, "_"))
    ? ""
    : value;
}
export function playerLabel(name?: string | null, number?: number | null) {
  return [number == null ? "" : `#${number}`, name || ""]
    .filter(Boolean)
    .join(" ");
}
export function scoreboard(summary: Summary) {
  // Derive from distinct stored events, including older analyses whose play
  // totals contained the broadcast score. Assisters must not add a goal.
  return summary.play.map((play) => ({
    team_name:
      summary.teams.find((t) => t.teamId === play.teamId)?.teamName ||
      "Team unavailable",
    score: summary.events.filter((event) => {
      if (event.eventType !== "goal") return false;
      const rows = summary.occurBy.filter((row) => row.eventId === event.eventId);
      const primary = rows.find((row) => row.role === "scorer") || rows[0];
      const teamName = event.teamName || primary?.teamName;
      return teamName === summary.teams.find((t) => t.teamId === play.teamId)?.teamName;
    }).length,
  }));
}
export function eventView(
  event: MatchEvent,
  occurrences: Occurrence[],
  features: Features,
) {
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
  if (event.eventType === "foul")
    title =
      features.flags.fouler_name && who
        ? `Foul by ${who}${other ? ` on ${other}` : ""}${team ? ` (${team})` : ""}`
        : `${team ? `${team} ` : ""}Foul`;
  return {
    title,
    rows,
    time: primary?.startTime ?? event.timeSec,
    type: event.eventType,
  };
}
export function visibleEvents(summary: Summary, features: Features) {
  return summary.events.filter((e) =>
    features.visible_event_types.includes(e.eventType.trim().toLowerCase()),
  );
}
export function chronological(matches: MatchRecord[]) {
  return [...matches].sort(
    (a, b) =>
      (Date.parse(b.matchDate) || 0) - (Date.parse(a.matchDate) || 0) ||
      b.matchId - a.matchId,
  );
}
