import { Platform } from "react-native";
import * as FileSystem from "expo-file-system/legacy";

export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

export class Api {
  constructor(base) {
    this.base = base;
  }

  async request(path, options = {}, timeout = 30000) {
    const controller = new AbortController();
    const cancel = () => controller.abort();
    if (options.signal?.aborted) cancel();
    else options.signal?.addEventListener("abort", cancel);
    const timer = setTimeout(() => controller.abort(), timeout);
    try {
      const response = await fetch(`${this.base}${path}`, {
        ...options,
        signal: controller.signal,
      });
      if (response.status === 204) return undefined;
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        const detail =
          payload.detail ??
          payload.message ??
          `Request failed (${response.status}).`;
        throw new ApiError(
          Array.isArray(detail)
            ? detail.map((e) => e.msg).join(" ")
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
      options.signal?.removeEventListener("abort", cancel);
    }
  }

  post(path, value, timeout) {
    return this.request(
      path,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(value),
      },
      timeout,
    );
  }

  login(email, password) {
    return this.post("/api/users/login", {
      email,
      password,
    });
  }

  register(username, email, password) {
    return this.post("/api/users/register", {
      username,
      email,
      password,
    });
  }

  user(id) {
    return this.request(`/api/users/${id}`);
  }

  teams() {
    return this.request("/api/teams");
  }

  features() {
    return this.request("/api/features");
  }
  // The native history API returns each saved match and its details together.
  // A completed batch already has a single matchId, shared by all its clips.
  async fetchAllMatches(signal) {
    const rows = await this.request(
      "/api/history/summaries?performance=true",
      {
        signal,
      },
      60000,
    );
    return rows.map((row) => ({
      ...row,
      ...row.match,
    }));
  }

  fetchPlayerTeams(signal) {
    return this.request("/api/players/roster-teams", {
      signal,
    });
  }

  matches(userId) {
    return this.request(`/api/matches?user_id=${userId}`);
  }

  summary(id) {
    return this.request(`/api/matches/${id}`);
  }

  writtenSummary(path, signal, team = "") {
    return this.request(
      `${path}/written-summary?team=${encodeURIComponent(team)}`,
      {
        method: "POST",
        signal,
      },
      210000,
    );
  }

  status(id) {
    return this.request(`/api/processing/status/${encodeURIComponent(id)}`);
  }

  result(id) {
    return this.request(`/api/processing/result/${encodeURIComponent(id)}`);
  }

  confirm(id, a, b, matchDate) {
    return this.post(
      `/api/processing/confirm-teams/${encodeURIComponent(id)}`,
      {
        match_date: matchDate,
        team_1_id: a.team_id,
        team_2_id: b.team_id,
        team_1_name: a.team_name,
        team_2_name: b.team_name,
      },
    );
  }

  confirmNames(id, first, second, matchDate) {
    return this.post(
      `/api/processing/confirm-teams/${encodeURIComponent(id)}`,
      {
        match_date: matchDate,
        team_1_name: first.trim(),
        team_2_name: second.trim(),
      },
    );
  }

  submitUrl(video_url, user_id) {
    return this.post(
      "/api/processing/submit-url",
      {
        video_url,
        user_id,
      },
      600000,
    );
  }

  async submitFile(
    asset,
    userId,
    path = "/api/processing/submit-file",
    fixtureId = "",
    transfer,
  ) {
    if (!/\.(mp4|mov|avi|mkv)$/i.test(asset.name))
      throw new Error("Choose an MP4, MOV, AVI or MKV video.");
    if ((asset.size || 0) > 2 * 1024 ** 3)
      throw new Error("Video exceeds the 2 GB limit.");
    if (Platform.OS !== "web") {
      // Expo SDK 58's native fetch accepts Blob/File parts, not React Native's
      // `{ uri, name, type }` multipart extension. Stream the picked URI with
      // the native uploader so large phone videos don't need JS memory copies.
      const task = FileSystem.createUploadTask(
        `${this.base}${path}`,
        asset.uri,
        {
          httpMethod: "POST",
          uploadType: FileSystem.FileSystemUploadType.MULTIPART,
          fieldName: "video",
          mimeType: asset.mimeType || "video/mp4",
          parameters: {
            user_id: String(userId),
            fixture_id: fixtureId,
          },
        },
        ({ totalBytesSent, totalBytesExpectedToSend }) => {
          if (totalBytesExpectedToSend > 0)
            transfer?.onProgress(
              Math.min(
                100,
                Math.round((totalBytesSent * 100) / totalBytesExpectedToSend),
              ),
            );
        },
      );
      if (transfer?.signal.aborted) throw new Error("Upload canceled.");
      const cancel = () => {
        task.cancelAsync().catch(() => undefined);
      };
      transfer?.signal.addEventListener("abort", cancel);
      const response = await task
        .uploadAsync()
        .finally(() => transfer?.signal.removeEventListener("abort", cancel));
      if (!response) throw new Error("Upload canceled.");
      let payload;
      try {
        payload = JSON.parse(response.body);
      } catch {
        throw new Error(`Video upload failed (${response.status}).`);
      }
      if (response.status < 200 || response.status >= 300) {
        const detail = payload.detail;
        throw new Error(
          Array.isArray(detail)
            ? detail.map((e) => e.msg).join(" ")
            : String(detail || `Video upload failed (${response.status}).`),
        );
      }
      return payload;
    }
    const form = new FormData();
    appendAsset(form, "video", asset);
    form.append("user_id", String(userId));
    if (fixtureId) form.append("fixture_id", fixtureId);
    return this.request(
      path,
      {
        method: "POST",
        body: form,
        signal: transfer?.signal,
      },
      3600000,
    );
  }

  references(id) {
    return this.request(`/api/players/${id}/reference-images`);
  }

  async addReferences(id, assets) {
    if (Platform.OS !== "web") {
      const { File } = await import("expo-file-system");
      const form = new FormData();
      for (const asset of assets)
        form.append("images", new File(asset.uri), asset.name);
      return this.request(
        "/api/players/" + id + "/reference-images",
        {
          method: "POST",
          body: form,
        },
        300000,
      );
    }
    const body = new FormData();
    assets.forEach((asset) => appendAsset(body, "images", asset));
    return this.request(
      `/api/players/${id}/reference-images`,
      {
        method: "POST",
        body,
      },
      300000,
    );
  }

  deleteReference(id, imageId) {
    return this.request(
      `/api/players/${id}/reference-images/${encodeURIComponent(imageId)}`,
      {
        method: "DELETE",
      },
    );
  }
}

function appendAsset(form, field, asset) {
  if (Platform.OS === "web" && asset.file)
    form.append(field, asset.file, asset.name);
  else
    form.append(field, {
      uri: asset.uri,
      name: asset.name,
      type: asset.mimeType || "application/octet-stream",
    });
}
