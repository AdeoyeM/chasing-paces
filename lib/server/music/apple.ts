import { sign } from "node:crypto";
import type { Playlist } from "./index";

export function isConfigured(): boolean {
  return Boolean(
    process.env.APPLE_MUSIC_TEAM_ID && process.env.APPLE_MUSIC_KEY_ID && process.env.APPLE_MUSIC_PRIVATE_KEY,
  );
}

const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");

/**
 * Apple Music has no client secret. Instead the server proves who it is with a
 * short-lived token signed by the MusicKit private key from the Apple Developer account.
 */
export function developerToken(now = Date.now()): string {
  const issuedAt = Math.floor(now / 1000);
  const unsigned = [
    encode({ alg: "ES256", kid: process.env.APPLE_MUSIC_KEY_ID }),
    encode({ iss: process.env.APPLE_MUSIC_TEAM_ID, iat: issuedAt, exp: issuedAt + 3600 }),
  ].join(".");
  // Environment variables can't hold real line breaks on every host, so the key may use "\n".
  const key = process.env.APPLE_MUSIC_PRIVATE_KEY!.replace(/\\n/g, "\n");
  const signature = sign("sha256", Buffer.from(unsigned), { key, dsaEncoding: "ieee-p1363" });
  return `${unsigned}.${signature.toString("base64url")}`;
}

interface ApplePlaylist {
  id: string;
  attributes?: {
    name?: string;
    curatorName?: string;
    url?: string;
    description?: { short?: string; standard?: string };
    artwork?: { url?: string };
  };
}

export async function searchPlaylists(term: string, storefront: string): Promise<Playlist[]> {
  const query = new URLSearchParams({ term, types: "playlists", limit: "10" });
  const response = await fetch(
    `https://api.music.apple.com/v1/catalog/${encodeURIComponent(storefront)}/search?${query}`,
    { headers: { Authorization: `Bearer ${developerToken()}` } },
  );
  if (!response.ok) throw new Error(`Apple Music search failed: ${response.status}`);

  const body = (await response.json()) as { results?: { playlists?: { data?: ApplePlaylist[] } } };
  return (body.results?.playlists?.data ?? []).map((item) => ({
    id: item.id,
    provider: "apple" as const,
    name: item.attributes?.name ?? "",
    description: item.attributes?.description?.short ?? item.attributes?.description?.standard ?? "",
    owner: item.attributes?.curatorName ?? null,
    // Artwork URLs are templates with {w}x{h} placeholders for the size wanted.
    imageUrl: item.attributes?.artwork?.url?.replace("{w}", "300").replace("{h}", "300") ?? null,
    url: item.attributes?.url ?? `https://music.apple.com/${storefront}/playlist/${item.id}`,
  }));
}
