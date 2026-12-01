const path = require("node:path");
const root = process.env.SPECTRAL_APP_ROOT ?? path.resolve(__dirname, "..");
const { fetchInstagramProfilesBatch } = require(path.join(root, "src/lib/instagram.ts"));
const { prisma, pool, withAgentRun } = require(path.join(root, "src/lib/agent-runner.js"));
const { compatibleCity, normalizedPlace, normalizeInstagramHandle, verifyLocationSources } = require("../src/lib/verified-home-base.js");

const { applyVerifiedLocation } = require("../src/lib/apply-verified-location.js");

const { searchArtistSources, matchesDiscoveredProfile, recentArtistSearches } = require("../src/lib/discover-location-sources.js");

const discover = process.argv.includes("--discover");
const reuseOnly = process.argv.includes("--reuse-only");
const live = process.argv.includes("--live");
const limitFlag = process.argv.indexOf("--limit");
const limit = limitFlag < 0 ? Infinity : Number(process.argv[limitFlag + 1]);
async function main() {
  const artists = await prisma.artist.findMany({
    select: { id: true, name: true, location: true, city: true, updatedAt: true, instagramHandle: true, officialSiteUrl: true, leads: { select: { status: true } } },
    orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
  });
  const unresolved = artists.filter(artist => !artist.city && !normalizedPlace(artist.location)?.city);
  const targets = unresolved.filter(artist => !discover || (
    !artist.instagramHandle && !artist.officialSiteUrl
    && artist.leads.some(lead => lead.status === "NEW" || lead.status === "QUALIFIED")
  )).slice(0, limit);
  const report = {
    artists: artists.length, unresolved: unresolved.length, checked: targets.length,
    profiles: 0, websites: 0, noSource: 0, conflicting: 0, proposed: 0,
    updated: 0, restoredMissing: 0, leadsRescored: 0, concurrentChanges: 0, searchMatches: 0, searchFailed: 0,
  };
  const discoveredSources = new Map();
  if (discover) {
    const previous = await recentArtistSearches(targets).catch(() => ({ sources: new Map(), searched: new Set() }));
    for (const [name, source] of previous.sources) discoveredSources.set(name, source);
    const remaining = reuseOnly ? [] : targets.filter(artist => !previous.searched.has(artist.name));
    console.log("Reused search results for " + previous.searched.size + " artists");
    if (reuseOnly) report.searchFailed = targets.length - previous.searched.size;
    for (let offset = 0; offset < remaining.length; offset += 60) {
      const groups = [0, 20, 40].map(start => remaining.slice(offset + start, offset + start + 20));
      const searches = await Promise.allSettled(groups.map(searchArtistSources));
      for (const [index, search] of searches.entries()) {
        if (search.status === "fulfilled") {
          for (const [name, source] of search.value) discoveredSources.set(name, source);
        } else {
          report.searchFailed += groups[index].length;
          console.error("Source search failed for " + groups[index].length + " artists: " + search.reason.message);
        }
      }
      console.log("Public sources identified: " + discoveredSources.size + " across " + Math.min(offset + 60, remaining.length) + " new" + " searches");
    }
  }
  report.searchMatches = discoveredSources.size;
  const handles = [...new Set(targets.map(artist => normalizeInstagramHandle(
    artist.instagramHandle || discoveredSources.get(artist.name)?.instagramHandle
  )).filter(Boolean))];
  const profiles = new Map();
  for (let offset = 0; offset < handles.length; offset += 50) {
    const groups = await Promise.all([handles.slice(offset, offset + 25), handles.slice(offset + 25, offset + 50)]
      .map(group => fetchInstagramProfilesBatch(group, 25)));
    for (const group of groups) for (const [handle, profile] of group) profiles.set(handle, profile);
    console.log("Instagram profiles received: " + profiles.size + "/" + Math.min(offset + 50, handles.length));
  }
  report.profiles = profiles.size;
  for (let offset = 0; offset < targets.length; offset += 8) {
    const batch = targets.slice(offset, offset + 8);
    const sources = await Promise.all(batch.map(async artist => {
      const discovered = discoveredSources.get(artist.name);
      const handle = normalizeInstagramHandle(artist.instagramHandle || discovered?.instagramHandle);
      let profile = profiles.get(handle);
      if (profile && !artist.instagramHandle && !matchesDiscoveredProfile(artist.name, profile)) profile = undefined;
      const site = artist.officialSiteUrl || discovered?.officialSiteUrl;
      const url = site || profile?.externalUrl;
      if (!profile && !url) report.noSource++;
      if (url) report.websites++;
      const { evidence, conflicting } = await verifyLocationSources({
        ...artist,
        instagramHandle: handle,
        officialSiteUrl: site,
      }, profile);
      if (conflicting) report.conflicting++;
      return evidence;
    }));
    for (const [index, evidence] of sources.entries()) {
      if (!evidence) continue;
      const artist = batch[index];
      if (!compatibleCity(normalizedPlace(artist.location), evidence.location)) {
        report.conflicting++;
        continue;
      }
      report.proposed++;
      if (live) {
        const rescored = await applyVerifiedLocation(prisma, artist, evidence);
        if (rescored === null) {
          report.concurrentChanges++;
          continue;
        }
        report.updated++;
        if (!artist.location) report.restoredMissing++;
        report.leadsRescored += rescored;
      }
      console.log(JSON.stringify({ artist: artist.name, before: artist.location, city: evidence.location.formatted, source: evidence.source }));
    }
    if (offset && offset % 80 === 0) console.log("Artists checked: " + offset + "/" + targets.length);
  }
  console.log(JSON.stringify(report));
  return report;
}

(live ? withAgentRun(discover ? "discover-verified-locations" : "refresh-verified-locations", { dryRun: false }, main) : main())
  .catch(error => { console.error(error.message); process.exitCode = 1; })
  .finally(async () => { await prisma.$disconnect(); await pool.end(); });
