/** @jest-environment node */
import { generateKeyPairSync, verify as verifySignature } from "node:crypto";
import { GET as playlists } from "@/app/api/music/playlists/route";
import { PATCH as updateMe } from "@/app/api/me/route";
import { rankPlaylists, searchTerm, type Playlist } from "@/lib/server/music";
import { developerToken } from "@/lib/server/music/apple";
import { resetForTests } from "@/lib/server/music/spotify";
import { mockFetch, request, signUp, withTestDatabase } from "@/test-support/api";

withTestDatabase();

const env = { ...process.env };
afterEach(() => {
  process.env = { ...env };
  resetForTests();
});

const spotifySearch = {
  playlists: {
    items: [
      {
        id: "abc",
        name: "165 BPM Running",
        description: "Steady tempo",
        owner: { display_name: "Run Club" },
        images: [{ url: "https://img.example/abc.jpg" }],
        external_urls: { spotify: "https://open.spotify.com/playlist/abc" },
      },
      null,
      { id: "def", name: "Fast Miles", description: null, images: null },
    ],
  },
};

describe("GET /api/music/playlists with Spotify", () => {
  beforeEach(() => {
    process.env.SPOTIFY_CLIENT_ID = "id";
    process.env.SPOTIFY_CLIENT_SECRET = "secret";
  });

  it("searches by tempo and returns playlists in a common shape", async () => {
    const calls = mockFetch({
      "https://accounts.spotify.com/api/token": { access_token: "app-token", expires_in: 3600 },
      "https://api.spotify.com/v1/search": spotifySearch,
    });
    const { token } = await signUp();

    const response = await playlists(request("GET", "/api/music/playlists?bpm=165&provider=spotify", { token }));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toMatchObject({ provider: "spotify", bpm: 165 });
    expect(body.playlists).toEqual(
      expect.arrayContaining([
        {
          id: "abc",
          provider: "spotify",
          name: "165 BPM Running",
          description: "Steady tempo",
          owner: "Run Club",
          imageUrl: "https://img.example/abc.jpg",
          url: "https://open.spotify.com/playlist/abc",
        },
        expect.objectContaining({ id: "def", description: "", imageUrl: null, url: "https://open.spotify.com/playlist/def" }),
      ]),
    );
    // The null entry Spotify returns for a withheld playlist is dropped.
    expect(body.playlists).toHaveLength(2);

    const search = calls.find((call) => call.url.startsWith("https://api.spotify.com"))!;
    expect(new URL(search.url).searchParams.get("q")).toBe("165 bpm running");
    expect((search.init?.headers as Record<string, string>).Authorization).toBe("Bearer app-token");
  });

  it("reuses the app token between searches", async () => {
    const calls = mockFetch({
      "https://accounts.spotify.com/api/token": { access_token: "app-token", expires_in: 3600 },
      "https://api.spotify.com/v1/search": spotifySearch,
    });
    const { token } = await signUp();
    await playlists(request("GET", "/api/music/playlists?bpm=165&provider=spotify", { token }));
    await playlists(request("GET", "/api/music/playlists?bpm=170&provider=spotify", { token }));
    expect(calls.filter((call) => call.url.includes("/api/token"))).toHaveLength(1);
  });

  it("uses the music service saved on the profile when none is given", async () => {
    mockFetch({
      "https://accounts.spotify.com/api/token": { access_token: "app-token", expires_in: 3600 },
      "https://api.spotify.com/v1/search": spotifySearch,
    });
    const { token } = await signUp();
    expect((await playlists(request("GET", "/api/music/playlists?bpm=165", { token }))).status).toBe(400);

    await updateMe(request("PATCH", "/api/me", { token, body: { musicProvider: "spotify" } }));
    const response = await playlists(request("GET", "/api/music/playlists?bpm=165", { token }));
    expect((await response.json()).provider).toBe("spotify");
  });

  it("reports a failure at Spotify as a bad gateway", async () => {
    jest.spyOn(console, "error").mockImplementation(() => undefined);
    mockFetch({});
    const { token } = await signUp();
    const response = await playlists(request("GET", "/api/music/playlists?bpm=165&provider=spotify", { token }));
    expect(response.status).toBe(502);
  });
});

describe("GET /api/music/playlists with Apple Music", () => {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });

  beforeEach(() => {
    process.env.APPLE_MUSIC_TEAM_ID = "TEAM123456";
    process.env.APPLE_MUSIC_KEY_ID = "KEY1234567";
    // Stored the way a host's environment variable would hold it: one line with \n escapes.
    process.env.APPLE_MUSIC_PRIVATE_KEY = privateKey
      .export({ type: "pkcs8", format: "pem" })
      .toString()
      .replace(/\n/g, "\\n");
  });

  it("signs a developer token Apple can verify", () => {
    const [header, payload, signature] = developerToken().split(".");
    const decode = (part: string) => JSON.parse(Buffer.from(part, "base64url").toString());

    expect(decode(header)).toEqual({ alg: "ES256", kid: "KEY1234567" });
    expect(decode(payload)).toMatchObject({ iss: "TEAM123456" });
    expect(decode(payload).exp - decode(payload).iat).toBe(3600);
    expect(
      verifySignature("sha256", Buffer.from(`${header}.${payload}`), { key: publicKey, dsaEncoding: "ieee-p1363" },
        Buffer.from(signature, "base64url")),
    ).toBe(true);
  });

  it("searches the chosen storefront and sizes the artwork", async () => {
    const calls = mockFetch({
      "https://api.music.apple.com/v1/catalog/us/search": {
        results: {
          playlists: {
            data: [
              {
                id: "pl.123",
                attributes: {
                  name: "Running 165 BPM",
                  curatorName: "Apple Music Fitness",
                  url: "https://music.apple.com/us/playlist/pl.123",
                  description: { short: "Keep the pace" },
                  artwork: { url: "https://img.example/{w}x{h}.jpg" },
                },
              },
            ],
          },
        },
      },
    });
    const { token } = await signUp();

    const response = await playlists(
      request("GET", "/api/music/playlists?bpm=165&provider=apple&storefront=us", { token }),
    );
    expect((await response.json()).playlists).toEqual([
      {
        id: "pl.123",
        provider: "apple",
        name: "Running 165 BPM",
        description: "Keep the pace",
        owner: "Apple Music Fitness",
        imageUrl: "https://img.example/300x300.jpg",
        url: "https://music.apple.com/us/playlist/pl.123",
      },
    ]);
    expect(new URL(calls[0].url).searchParams.get("types")).toBe("playlists");
  });
});

describe("GET /api/music/playlists validation", () => {
  it("requires signing in", async () => {
    expect((await playlists(request("GET", "/api/music/playlists?bpm=165&provider=spotify"))).status).toBe(401);
  });

  it.each(["", "fast", "20", "165.5", "400"])("rejects bpm=%s", async (bpm) => {
    const { token } = await signUp();
    const response = await playlists(request("GET", `/api/music/playlists?bpm=${bpm}&provider=spotify`, { token }));
    expect(response.status).toBe(400);
  });

  it("rejects an unknown provider or storefront", async () => {
    const { token } = await signUp();
    expect((await playlists(request("GET", "/api/music/playlists?bpm=165&provider=tidal", { token }))).status).toBe(400);
    expect(
      (await playlists(request("GET", "/api/music/playlists?bpm=165&provider=apple&storefront=../x", { token }))).status,
    ).toBe(400);
  });

  it("says so when the service has no credentials on the server", async () => {
    delete process.env.SPOTIFY_CLIENT_ID;
    const { token } = await signUp();
    const response = await playlists(request("GET", "/api/music/playlists?bpm=165&provider=spotify", { token }));
    expect(response.status).toBe(503);
    expect((await response.json()).error.code).toBe("provider_not_configured");
  });
});

describe("playlist ranking", () => {
  const playlist = (id: string, name: string): Playlist => ({
    id, name, provider: "spotify", description: "", owner: null, imageUrl: null, url: "",
  });

  it("builds the search phrase from the tempo", () => {
    expect(searchTerm(172)).toBe("172 bpm running");
  });

  it("keeps every playlist", () => {
    const input = [playlist("a", "Chill"), playlist("b", "165 BPM"), playlist("c", "Run")];
    expect(rankPlaylists(input, 165).map((p) => p.id).sort()).toEqual(["a", "b", "c"]);
  });

  test.todo("lists playlists that mention the target tempo first");
});
