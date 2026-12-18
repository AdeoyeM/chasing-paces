import { ApiError } from "../http";
import type { MusicProvider } from "../users";
import * as apple from "./apple";
import * as spotify from "./spotify";

export interface Playlist {
  id: string;
  provider: MusicProvider;
  name: string;
  description: string;
  owner: string | null;
  imageUrl: string | null;
  url: string;
}

/** Neither service exposes song tempo to new apps, so playlists are found by name. */
export function searchTerm(bpm: number): string {
  return `${bpm} bpm running`;
}

/**
 * How well a playlist matches the target tempo. Higher scores are listed first;
 * playlists with equal scores keep the order the music service returned them in.
 */
export function scorePlaylist(playlist: Playlist, bpm: number): number {
  // TODO(human): score the playlist against the target bpm.
  void playlist;
  void bpm;
  return 0;
}

export function rankPlaylists(playlists: Playlist[], bpm: number): Playlist[] {
  return playlists
    .map((playlist, index) => ({ playlist, index, score: scorePlaylist(playlist, bpm) }))
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map((entry) => entry.playlist);
}

export async function findPlaylists(provider: MusicProvider, bpm: number, storefront: string): Promise<Playlist[]> {
  const service = provider === "spotify" ? spotify : apple;
  if (!service.isConfigured()) {
    throw new ApiError(503, "provider_not_configured", `${provider} is not set up on the server`);
  }
  try {
    return rankPlaylists(await service.searchPlaylists(searchTerm(bpm), storefront), bpm);
  } catch (error) {
    console.error(error);
    throw new ApiError(502, "provider_error", `Could not reach ${provider}`);
  }
}
