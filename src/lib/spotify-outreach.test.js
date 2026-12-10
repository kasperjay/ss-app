const { test } = require("node:test");
const assert = require("node:assert/strict");
const { verifiedTrackTitle, verifiedReleaseTitle } = require("./spotify-outreach");
test("Spotify titles require exact title and matching track artist; failures omit titles", async () => {
  process.env.SPOTIFY_CLIENT_ID = "test";
  process.env.SPOTIFY_CLIENT_SECRET = "test";
  const artist = "a".repeat(22);
  const album = "b".repeat(22);
  const mock = (trackArtist, name = "Actual Song") => async url => ({
    ok: true,
    json: async () => url.includes("api/token") ? { access_token: "test" }
      : url.includes("/artists/") ? { items: [{ id: album }] }
      : { items: [{ name, artists: [{ id: trackArtist }] }] },
  });
  assert.equal(await verifiedTrackTitle(artist, "Actual Song", mock(artist)), "Actual Song");
  assert.equal(await verifiedTrackTitle(artist, "Invented Song", mock(artist)), null);
  assert.equal(await verifiedTrackTitle(artist, "Actual Song", mock("other")), null);
  assert.equal(await verifiedTrackTitle(null, "Actual Song", mock(artist)), null);
  assert.equal(await verifiedTrackTitle(artist, "Actual Song", async () => { throw Error("offline"); }), null);
});
test("Spotify album releases are verified by exact title and artist", async () => {
  process.env.SPOTIFY_CLIENT_ID = "test";
  process.env.SPOTIFY_CLIENT_SECRET = "test";
  const artist = "a".repeat(22);
  const mock = (owner) => async (url) => ({
    ok: true,
    json: async () => url.includes("api/token") ? { access_token: "test" } : {
      items: [{ name: "Today's Minor Victories", album_type: "album", artists: [{ id: owner }] }],
    },
  });
  assert.equal(await verifiedReleaseTitle(artist, "Today's Minor Victories", null, null, mock(artist)), "Today's Minor Victories");
  assert.equal(await verifiedReleaseTitle(artist, "Other Album", null, null, mock(artist)), null);
  assert.equal(await verifiedReleaseTitle(artist, "Today's Minor Victories", null, null, mock("other")), null);
  const album = "b".repeat(22);
  const byId = async (url) => ({ ok: true, json: async () => url.includes('api/token')
    ? { access_token: 'test' }
    : { name: "Today's Minor Victories", artists: [{ id: artist }] } });
  assert.equal(await verifiedReleaseTitle(artist, "Today's Minor Victories", album, null, byId), "Today's Minor Victories");
  const denied = async (url) => url.includes('api/token')
    ? { ok: true, json: async () => ({ access_token: 'test' }) }
    : { ok: false, status: 403 };
  assert.equal(await verifiedReleaseTitle(artist, "Today's Minor Victories", album,
    `https://open.spotify.com/album/${album}`, denied), "Today's Minor Victories");
  assert.equal(await verifiedReleaseTitle(artist, "Today's Minor Victories", album,
    'https://example.com/not-spotify', denied), null);
});
