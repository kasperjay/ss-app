const test = require("node:test");
const assert = require("node:assert/strict");
const { firstPartyHomeBase, normalizedPlace, compatibleCity, officialSiteHomeBase } = require("./verified-home-base");
const { selectArtistSources, matchesDiscoveredProfile } = require("./discover-location-sources");
const { getProximityTier } = require("./scoring-core");

test("profile location evidence accepts city declarations and rejects prose or tour stops", () => {
  assert.equal(firstPartyHomeBase("Prog rock from Austin, TX", true).formatted, "Austin, TX");
  assert.equal(firstPartyHomeBase("Round Rock, TX 🌵", true).formatted, "Round Rock, TX");
  assert.equal(firstPartyHomeBase("Austin band playing short, and very loud", true), null);
  assert.equal(firstPartyHomeBase("Tour dates | Austin, TX | Dallas, TX", true), null);
  assert.equal(firstPartyHomeBase("Based in Austin, TX | Based in Dallas, TX", true), null);
});

test("a state-level location constrains the city and stays distinct from one", () => {
  const texas = normalizedPlace("Texas, USA");
  assert.equal(texas.city, null);
  assert.equal(compatibleCity(texas, firstPartyHomeBase("Based in San Francisco, CA")), false);
  assert.equal(compatibleCity(texas, firstPartyHomeBase("Based in San Antonio, TX")), true);
  assert.equal(getProximityTier({ city: "Bristol", state: "TN", location: "Bristol, TN" }).label, "Bristol, TN");
  assert.equal(getProximityTier({ bio: "Tour dates | Austin, TX | Dallas, TX" }).tier, "UNKNOWN");
});

test("ticket pages and unrelated Instagram profiles are excluded", async () => {
  assert.equal(await officialSiteHomeBase("https://www.tickettailor.com/events/act/123", "Example Band"), null);
  assert.deepEqual(selectArtistSources("Guzzlr", [
    { url: "https://instagram.com/p/recent-post/" },
    { url: "https://instagram.com/anotherband/" },
    { url: "https://instagram.com/guzzlrband/?hl=en" },
    { url: "https://guzzlr.bandcamp.com/" },
  ]), { instagramHandle: "guzzlrband", officialSiteUrl: "https://guzzlr.bandcamp.com/" });
  assert.equal(matchesDiscoveredProfile("Guzzlr", { fullName: "Another artist" }), false);
});
