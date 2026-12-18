import { badRequest, route } from "@/lib/server/http";
import { findPlaylists } from "@/lib/server/music";
import { requireUser } from "@/lib/server/sessions";
import * as validate from "@/lib/server/validation";

export const GET = route(async (request) => {
  const user = await requireUser(request);
  const query = new URL(request.url).searchParams;

  const bpm = Number(query.get("bpm"));
  if (!Number.isInteger(bpm) || bpm < 60 || bpm > 220) throw badRequest("bpm must be a whole number from 60 to 220");

  const provider = query.has("provider") ? validate.musicProvider(query.get("provider")) : user.music_provider;
  if (!provider) throw badRequest("Choose a music service on your profile first");

  const storefront = query.get("storefront") ?? "gb";
  if (!/^[a-z]{2}$/.test(storefront)) throw badRequest("storefront must be a two-letter country code");

  return Response.json({ provider, bpm, playlists: await findPlaylists(provider, bpm, storefront) });
});
