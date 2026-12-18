import type { Playlist } from "./index";

export function isConfigured(): boolean {
  return Boolean(process.env.SPOTIFY_CLIENT_ID && process.env.SPOTIFY_CLIENT_SECRET);
}

let cached: { token: string; expiresAt: number } | undefined;

/**
 * App-level access token (the "client credentials" flow). Searching public
 * playlists doesn't act on behalf of a user, so no user has to sign in to Spotify.
 */
async function accessToken(): Promise<string> {
  if (cached && cached.expiresAt > Date.now() + 60_000) return cached.token;

  const credentials = Buffer.from(`${process.env.SPOTIFY_CLIENT_ID}:${process.env.SPOTIFY_CLIENT_SECRET}`);
  const response = await fetch("https://accounts.spotify.com/api/token", {
    method: "POST",
    headers: {
      Authorization: `Basic ${credentials.toString("base64")}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: "grant_type=client_credentials",
  });
  if (!response.ok) throw new Error(`Spotify token request failed: ${response.status}`);

  const body = (await response.json()) as { access_token: string; expires_in: number };
  cached = { token: body.access_token, expiresAt: Date.now() + body.expires_in * 1000 };
  return cached.token;
}

interface SpotifyPlaylist {
  id: string;
  name: string;
  description: string | null;
  owner?: { display_name?: string | null };
  images?: { url: string }[] | null;
  external_urls?: { spotify?: string };
}

export async function searchPlaylists(term: string): Promise<Playlist[]> {
  const query = new URLSearchParams({ q: term, type: "playlist", limit: "10" });
  const response = await fetch(`https://api.spotify.com/v1/search?${query}`, {
    headers: { Authorization: `Bearer ${await accessToken()}` },
  });
  if (!response.ok) throw new Error(`Spotify search failed: ${response.status}`);

  const body = (await response.json()) as { playlists?: { items?: (SpotifyPlaylist | null)[] } };
  return (body.playlists?.items ?? [])
    // Spotify returns null in place of playlists it won't share with third-party apps.
    .filter((item): item is SpotifyPlaylist => item !== null)
    .map((item) => ({
      id: item.id,
      provider: "spotify" as const,
      name: item.name,
      description: item.description ?? "",
      owner: item.owner?.display_name ?? null,
      imageUrl: item.images?.[0]?.url ?? null,
      url: item.external_urls?.spotify ?? `https://open.spotify.com/playlist/${item.id}`,
    }));
}

export function resetForTests() {
  cached = undefined;
}
