const { normalizeInstagramHandle } = require("./verified-home-base");

const fingerprint = value => (value ?? "").normalize("NFKD").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

function selectArtistSources(name, results) {
  const identity = fingerprint(name);
  if (identity.length < 4) return {};
  const matches = value => {
    const slug = fingerprint(value);
    return slug === identity || /^(?:music|band|official|officialmusic|atx|tx)$/.test(slug.slice(identity.length))
      && slug.startsWith(identity);
  };
  let instagramHandle, officialSiteUrl;
  for (const result of results ?? []) {
    try {
      const url = new URL(result.url);
      if (url.protocol !== "https:") continue;
      const host = url.hostname.replace(/^www\./, "");
      const path = url.pathname.split("/").filter(Boolean);
      if (host === "instagram.com" && path.length === 1 && matches(path[0])) {
        instagramHandle ??= normalizeInstagramHandle(path[0]);
      } else if (path.length === 0 && matches(host.split(".")[0]) &&
        !/^(?:facebook|tiktok|spotify|youtube|soundcloud|linktr)(?:\.|$)/i.test(host)) {
        url.search = "";
        url.hash = "";
        officialSiteUrl ??= url.href;
      }
    } catch {
      // Ignore invalid search results.
    }
  }
  return { instagramHandle, officialSiteUrl };
}

function sourceQuery(name) {
  return '"' + name.replace(/["\r\n]/g, "").trim() + '" musician band official website Instagram';
}

async function recentArtistSearches(artists) {
  const sources = new Map();
  const searched = new Set();
  const token = process.env.APIFY_TOKEN;
  if (!token || artists.length === 0) return { sources, searched };
  const api = "https://api.apify.com/v2";
  const options = { headers: { Authorization: "Bearer " + token }, signal: AbortSignal.timeout(30000) };
  const response = await fetch(api + "/acts/apify~google-search-scraper/runs?limit=16&desc=1", options);
  if (!response.ok) return { sources, searched };
  const { data } = await response.json();
  const byQuery = new Map(artists.map(artist => [sourceQuery(artist.name), artist.name]));
  const recent = data.items.filter(run => Date.now() - Date.parse(run.startedAt) < 15 * 60_000);
  const datasets = await Promise.allSettled(recent.map(async run => {
    const result = await fetch(api + "/datasets/" + run.defaultDatasetId + "/items?limit=50", options);
    return result.ok ? result.json() : [];
  }));
  for (const dataset of datasets) {
    if (dataset.status !== "fulfilled") continue;
    for (const page of dataset.value) {
      const name = byQuery.get(page.searchQuery?.term);
      if (!name || !page.organicResults?.length || searched.has(name)) continue;
      searched.add(name);
      const candidate = selectArtistSources(name, page.organicResults);
      if (candidate.instagramHandle || candidate.officialSiteUrl) sources.set(name, candidate);
    }
  }
  return { sources, searched };
}

async function searchArtistSources(artists) {
  const token = process.env.APIFY_TOKEN;
  if (!token || artists.length === 0) return new Map();
  const queries = new Map(artists.map(artist => [
    sourceQuery(artist.name),
    artist.name,
  ]));
  const api = "https://api.apify.com/v2";
  const options = { headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" }, signal: AbortSignal.timeout(310000) };
  const start = await fetch(api + "/acts/apify~google-search-scraper/runs?waitForFinish=45", {
    ...options,
    method: "POST",
    body: JSON.stringify({ queries: [...queries.keys()].join("\n"), resultsPerPage: 5, countryCode: "us", maxPagesPerQuery: 1 }),
  });
  if (!start.ok) throw new Error("Artist search start returned HTTP " + start.status);
  let { data: run } = await start.json();
  try {
    while (run.status === "READY" || run.status === "RUNNING") {
      const state = await fetch(api + "/actor-runs/" + run.id + "?waitForFinish=15", options);
      if (!state.ok) throw new Error("Artist search status returned HTTP " + state.status);
      ({ data: run } = await state.json());
    }
  } catch (error) {
    if (!options.signal.aborted) throw error;
  }
  const response = await fetch(api + "/datasets/" + run.defaultDatasetId + "/items", {
    ...options, signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) throw new Error("Artist search dataset returned HTTP " + response.status);
  const sources = new Map();
  for (const page of await response.json()) {
    const name = queries.get(page.searchQuery?.term);
    if (!name) continue;
    const candidate = selectArtistSources(name, page.organicResults);
    if (candidate.instagramHandle || candidate.officialSiteUrl) sources.set(name, candidate);
  }
  return sources;
}

function matchesDiscoveredProfile(name, profile) {
  const identity = fingerprint(name);
  const displayName = fingerprint(profile?.fullName);
  return Boolean(identity && displayName && (displayName === identity
    || [identity + "music", identity + "band", identity + "official"].includes(displayName)));
}

module.exports = { searchArtistSources, selectArtistSources, matchesDiscoveredProfile, recentArtistSearches };
