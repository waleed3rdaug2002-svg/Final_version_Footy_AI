import { Platform } from "react-native";
import * as FileSystem from "expo-file-system/legacy";
import type { DocumentPickerAsset } from "expo-document-picker";
import type {
  User,
  Team,
  Job,
  MatchRecord,
  Summary,
  Features,
  JobResult,
} from "./domain";

export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

export class Api {
  constructor(readonly base: string) {}
  async request<T>(
    path: string,
    options: RequestInit = {},
    timeout = 30000,
  ): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);
    try {
      const response = await fetch(`${this.base}${path}`, {
        ...options,
        signal: controller.signal,
      });
      if (response.status === 204) return undefined as T;
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        const detail =
          payload.detail ??
          payload.message ??
          `Request failed (${response.status}).`;
        throw new ApiError(
          Array.isArray(detail)
            ? detail.map((e: { msg: string }) => e.msg).join(" ")
            : String(detail),
          response.status,
        );
      }
      return payload;
    } catch (error) {
      if (
        error instanceof TypeError ||
        (error instanceof Error && error.name === "AbortError")
      ) {
        throw new Error(
          `Unable to reach ${this.base}. Check Server Settings and make sure the FastAPI server is running.`,
        );
      }
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }
  post<T>(path: string, value: unknown, timeout?: number) {
    return this.request<T>(
      path,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(value),
      },
      timeout,
    );
  }
  login(email: string, password: string) {
    return this.post<{ success: boolean; user: User }>("/api/users/login", {
      email,
      password,
    });
  }
  register(username: string, email: string, password: string) {
    return this.post<{ success: boolean; user: User }>("/api/users/register", {
      username,
      email,
      password,
    });
  }
  user(id: number) {
    return this.request<User>(`/api/users/${id}`);
  }
  teams() {
    return this.request<Team[]>("/api/teams");
  }
  features() {
    return this.request<Features>("/api/features");
  }
  matches(userId: number) {
    return this.request<MatchRecord[]>(`/api/matches?user_id=${userId}`);
  }
  summary(id: number) {
    return this.request<Summary>(`/api/matches/${id}`);
  }
  status(id: string) {
    return this.request<Job>(
      `/api/processing/status/${encodeURIComponent(id)}`,
    );
  }
  result(id: string) {
    return this.request<{ result: JobResult }>(
      `/api/processing/result/${encodeURIComponent(id)}`,
    );
  }
  confirm(id: string, a: Team, b: Team) {
    return this.post(
      `/api/processing/confirm-teams/${encodeURIComponent(id)}`,
      {
        team_1_id: a.team_id,
        team_2_id: b.team_id,
        team_1_name: a.team_name,
        team_2_name: b.team_name,
      },
    );
  }
  confirmNames(id: string, first: string, second: string, matchDate?: string) {
    return this.post(`/api/processing/confirm-teams/${encodeURIComponent(id)}`, {
      match_date: matchDate,
      team_1_name: first.trim(),
      team_2_name: second.trim(),
    });
  }
  submitUrl(video_url: string, user_id: number) {
    return this.post<Job>(
      "/api/processing/submit-url",
      { video_url, user_id },
      600000,
    );
  }
  async submitFile(asset: DocumentPickerAsset, userId: number) {
    if (!/\.(mp4|mov|avi|mkv)$/i.test(asset.name))
      throw new Error("Choose an MP4, MOV, AVI or MKV video.");
    if ((asset.size || 0) > 2 * 1024 ** 3)
      throw new Error("Video exceeds the 2 GB limit.");
    if (Platform.OS !== "web") {
      // Expo SDK 58's native fetch accepts Blob/File parts, not React Native's
      // `{ uri, name, type }` multipart extension. Stream the picked URI with
      // the native uploader so large phone videos don't need JS memory copies.
      const response = await FileSystem.uploadAsync(
        `${this.base}/api/processing/submit-file`,
        asset.uri,
        {
          httpMethod: "POST",
          uploadType: FileSystem.FileSystemUploadType.MULTIPART,
          fieldName: "video",
          mimeType: asset.mimeType || "video/mp4",
          parameters: { user_id: String(userId) },
        },
      );
      let payload: Job;
      try {
        payload = JSON.parse(response.body) as Job;
      } catch {
        throw new Error(`Video upload failed (${response.status}).`);
      }
      if (response.status < 200 || response.status >= 300) {
        const detail = (payload as Job & { detail?: unknown }).detail;
        throw new Error(
          Array.isArray(detail)
            ? detail.map((e: { msg: string }) => e.msg).join(" ")
            : String(detail || `Video upload failed (${response.status}).`),
        );
      }
      return payload;
    }
    const form = new FormData();
    appendAsset(form, "video", asset);
    form.append("user_id", String(userId));
    return this.request<Job>(
      "/api/processing/submit-file",
      { method: "POST", body: form },
      3600000,
    );
  }
  references(id: number) {
    return this.request<ReferenceListing>(
      `/api/players/${id}/reference-images`,
    );
  }
  addReferences(id: number, assets: DocumentPickerAsset[]) {
    const body = new FormData();
    assets.forEach((asset) => appendAsset(body, "images", asset));
    return this.request<
      ReferenceListing & { stored: number; rejected: string[] }
    >(`/api/players/${id}/reference-images`, { method: "POST", body }, 300000);
  }
  deleteReference(id: number, imageId: string) {
    return this.request<void>(
      `/api/players/${id}/reference-images/${encodeURIComponent(imageId)}`,
      { method: "DELETE" },
    );
  }
}
export interface ReferenceListing {
  player_id: number;
  team: string;
  jersey_no: number;
  name: string;
  images: string[];
  max_images: number;
}
function appendAsset(
  form: FormData,
  field: string,
  asset: DocumentPickerAsset,
) {
  if (Platform.OS === "web" && asset.file)
    form.append(field, asset.file, asset.name);
  else
    form.append(field, {
      uri: asset.uri,
      name: asset.name,
      type: asset.mimeType || "application/octet-stream",
    } as unknown as Blob);
}
