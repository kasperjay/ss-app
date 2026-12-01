/**
 * Artist Enrichment Pipeline — Location & Genre
 *
 * 7-stage waterfall that resolves location, genre, and external bio.
 * Each stage short-circuits as soon as it finds a confident answer.
 *
 * Stage 1: Raw scraper fields (locationName, city, etc.)
 * Stage 2: IG Bio regex (📍Austin, TX / "Based in Seattle")
 * Stage 3: MusicBrainz API   — location + genre tags (free, no key)
 * Stage 4: Last.fm API       — location + top tags + bio (LASTFM_API_KEY)
 * Stage 5: Discogs API       — genres/styles + profile bio (DISCOGS_TOKEN)
 * Stage 6: Google Search     — find artist homepage (APIFY_TOKEN)
 * Stage 7: Homepage scrape   — meta tags + "based in" text
 */

import { officialSiteHomeBase } from "./verified-home-base";
import {
  parseLocationString,
  extractLocationFromText,
  isAustinVenue,
  isGarbageLocation,
} from "./location-parser";

export type EnrichmentResult = {
  location: string | null;
  city: string | null;
  state: string | null;
  country: string | null;
  genre: string | null;
  externalBio: string | null;
  externalBioSource: "lastfm" | "discogs" | null;
};

export type LocationInput = {
  /** Artist display name — required for MB, Last.fm, Discogs, Google */
  name: string;
  /** Raw Instagram biography text */
  bio?: string | null;
  /** URL linked on the IG profile — used as first homepage candidate */
  externalUrl?: string | null;
  /** Raw key-value bag from the scraper */
  rawData?: Record<string, unknown>;
  /** Skip the Google/homepage stages (Apify has a per-run cost) */
  skipGoogle?: boolean;
};

// ─────────────────────────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────────────────────────
const clean = (s: string) =>
  s
    .trim()
    .replace(/[.,|•–\-]+$/, "")
    .trim();

const validLocation = (s: string | null | undefined): string | null => {
  if (!s) return null;
  const parsed = parseLocationString(s);
  return parsed ? parsed.formatted : null;
};

const validGenre = (s: string | null | undefined): string | null => {
  if (!s) return null;
  const c = clean(s);
  if (c.length < 2 || c.length > 60) return null;
  return c;
};

const stripHtml = (html: string) =>
  html.replace(/<[^>]+>/g, " ").replace(/\s{2,}/g, " ").trim();

// ─────────────────────────────────────────────────────────────────────────────
// Stage 1 — Raw scraper fields
// ─────────────────────────────────────────────────────────────────────────────
const fromRawFields = (raw: Record<string, unknown>): string | null => {
  const keys = [
    "locationName", "city",
    "hometown", "hometown_location", "place", "region", "location",
  ];
  for (const k of keys) {
    const v = raw[k];
    if (typeof v === "string") {
      const parsed = parseLocationString(v);
      if (parsed) return parsed.formatted;
    }
  }

  return null;
};

// ─────────────────────────────────────────────────────────────────────────────
// Stage 2 — IG Bio regex & extraction
// ─────────────────────────────────────────────────────────────────────────────
const fromBio = (bio: string, name?: string): string | null => {
  const extracted = extractLocationFromText(bio, { artistName: name, homeBaseOnly: true });
  return extracted ? extracted.formatted : null;
};

// ─────────────────────────────────────────────────────────────────────────────
// Stage 3 — MusicBrainz
// ─────────────────────────────────────────────────────────────────────────────
const fromMusicBrainz = async (
  name: string
): Promise<{ location: string | null; genre: string | null }> => {
  try {
    const q = encodeURIComponent(`artist:"${name}"`);
    const res = await fetch(
      `https://musicbrainz.org/ws/2/artist/?query=${q}&limit=5&fmt=json`,
      {
        headers: {
          "User-Agent": "SpectralSoundworks/1.0 (https://spectralsoundworks.com)",
          Accept: "application/json",
        },
        signal: AbortSignal.timeout(8000),
      }
    );
    if (!res.ok) return { location: null, genre: null };
    const data = (await res.json()) as {
      artists?: Array<{
        name?: string;
        score?: number;
        area?: { name?: string };
        "begin-area"?: { name?: string };
        tags?: Array<{ name: string; count: number }>;
      }>;
    };

    const matches = (data.artists ?? []).filter(
      (artist) => artist.name?.trim().toLowerCase() === name.trim().toLowerCase()
        && (artist.score ?? 0) >= 90
    );
    if (matches.length !== 1) return { location: null, genre: null };
    const [top] = matches;

    const beginArea = top["begin-area"]?.name;
    const area = top.area?.name;
    let mbCandidate: string | null = null;
    if (beginArea && area && beginArea !== area) {
      mbCandidate = `${beginArea}, ${area}`;
    } else {
      mbCandidate = beginArea ?? area ?? null;
    }
    const parsedMb = mbCandidate ? parseLocationString(mbCandidate) : null;
    const location = parsedMb ? parsedMb.formatted : validLocation(mbCandidate);

    const tags = (top.tags ?? []).sort((a, b) => b.count - a.count);
    const genre = validGenre(tags[0]?.name ?? null);
    return { location, genre };
  } catch {
    return { location: null, genre: null };
  }
};

// ─────────────────────────────────────────────────────────────────────────────
// Stage 4 — Last.fm
// ─────────────────────────────────────────────────────────────────────────────
const fromLastFm = async (
  name: string,
  apiKey: string
): Promise<{ location: string | null; genre: string | null; bio: string | null }> => {
  try {
    const params = new URLSearchParams({
      method: "artist.getinfo",
      artist: name,
      api_key: apiKey,
      format: "json",
      autocorrect: "1",
    });
    const res = await fetch(`https://ws.audioscrobbler.com/2.0/?${params}`, {
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return { location: null, genre: null, bio: null };
    const data = (await res.json()) as {
      artist?: {
        name?: string;
        bio?: { summary?: string; content?: string };
        tags?: { tag?: Array<{ name: string }> };
        stats?: { listeners?: string };
      };
      error?: number;
    };
    if (data.error || data.artist?.name?.trim().toLowerCase() !== name.trim().toLowerCase()) return { location: null, genre: null, bio: null };

    const artist = data.artist!;

    // Extract genre from tags
    const tags = artist.tags?.tag ?? [];
    const genre = validGenre(tags[0]?.name ?? null);

    // Extract location from bio text
    const bioText = stripHtml(artist.bio?.summary ?? artist.bio?.content ?? "");
    // Remove Last.fm's boilerplate footer link
    const cleanBio = bioText.replace(/Read more on Last\.fm.*$/i, "").trim();
    const location = cleanBio ? fromBio(cleanBio, name) : null;

    const bio = cleanBio.length > 20 ? cleanBio.substring(0, 1200) : null;
    return { location, genre, bio };
  } catch {
    return { location: null, genre: null, bio: null };
  }
};

// ─────────────────────────────────────────────────────────────────────────────
// Stage 5 — Discogs
// ─────────────────────────────────────────────────────────────────────────────
const fromDiscogs = async (
  name: string,
  token: string
): Promise<{ location: string | null; genre: string | null; bio: string | null }> => {
  try {
    const searchRes = await fetch(
      `https://api.discogs.com/database/search?${new URLSearchParams({
        q: name,
        type: "artist",
        per_page: "3",
      })}`,
      {
        headers: {
          "User-Agent": "SpectralSoundworks/1.0",
          Authorization: `Discogs token=${token}`,
        },
        signal: AbortSignal.timeout(8000),
      }
    );
    if (!searchRes.ok) return { location: null, genre: null, bio: null };
    const searchData = (await searchRes.json()) as {
      results?: Array<{ id?: number; title?: string; genre?: string[]; style?: string[]; resource_url?: string }>;
    };

    const top = searchData.results?.[0];
    if (!top?.resource_url || top.title?.trim().toLowerCase() !== name.trim().toLowerCase()) return { location: null, genre: null, bio: null };

    // Fetch full artist record for profile bio
    const artistRes = await fetch(top.resource_url, {
      headers: {
        "User-Agent": "SpectralSoundworks/1.0",
        Authorization: `Discogs token=${token}`,
      },
      signal: AbortSignal.timeout(8000),
    });
    if (!artistRes.ok) return { location: null, genre: null, bio: null };
    const artistData = (await artistRes.json()) as {
      profile?: string;
      genres?: string[];
      styles?: string[];
      name?: string;
    };

    const genres = artistData.genres ?? top.genre ?? [];
    const styles = artistData.styles ?? top.style ?? [];
    const genre = validGenre(genres[0] ?? styles[0] ?? null);

    const profileText = (artistData.profile ?? "")
      // Remove Discogs markup [a=...], [l=...], etc.
      .replace(/\[([a-z]|url)=[^\]]+\]/gi, "")
      .replace(/</g, "").trim();
    const location = profileText ? fromBio(profileText, name) : null;
    const bio = profileText.length > 20 ? profileText.substring(0, 1200) : null;

    return { location, genre, bio };
  } catch {
    return { location: null, genre: null, bio: null };
  }
};

// ─────────────────────────────────────────────────────────────────────────────
// Stage 6 — Google Search → Homepage
// (imported lazily to avoid circular deps)
// ─────────────────────────────────────────────────────────────────────────────
const findHomepageViaGoogle = async (
  name: string,
  apifyToken: string
): Promise<string | null> => {
  try {
    const { discoverArtistHomepage } = await import("./google-search");
    return discoverArtistHomepage(name, apifyToken);
  } catch {
    return null;
  }
};

// ─────────────────────────────────────────────────────────────────────────────
// Stage 7 — Homepage scrape
// ─────────────────────────────────────────────────────────────────────────────
// ─────────────────────────────────────────────────────────────────────────────
// Main export: resolveArtistEnrichment
// ─────────────────────────────────────────────────────────────────────────────
export const resolveArtistEnrichment = async (
  input: LocationInput
): Promise<EnrichmentResult> => {
  const { name, bio, externalUrl, rawData, skipGoogle } = input;
  let location: string | null = null;
  const hasCity = () => Boolean(parseLocationString(location)?.city);
  const considerLocation = (candidate: string | null) => {
    const current = parseLocationString(location);
    const next = parseLocationString(candidate);
    if (!location || (!current?.city && next?.city
      && (!current?.country || current.country.toLowerCase() === next.country?.toLowerCase())
      && (!current?.state || current.state === next.state))) {
      location = candidate;
    }
  };
  let genre: string | null = null;
  let externalBio: string | null = null;
  let externalBioSource: EnrichmentResult["externalBioSource"] = null;

  const formatResult = (loc: string | null, g: string | null): EnrichmentResult => {
    const parsed = loc ? parseLocationString(loc) : null;
    return {
      location: parsed ? parsed.formatted : loc,
      city: parsed?.city ?? null,
      state: parsed?.state ?? null,
      country: parsed?.country ?? null,
      genre: g,
      externalBio,
      externalBioSource,
    };
  };

  // Stage 1 — Raw scraper fields
  if (rawData) {
    location = fromRawFields(rawData);
    if (location) console.log(`[enrich] Stage 1 → location: "${location}"`);
  }

  // Stage 2 — IG bio regex
  if (!hasCity() && bio) {
    considerLocation(fromBio(bio, name));
    if (location) console.log(`[enrich] Stage 2 (bio) → location: "${location}"`);
  }

  // Short-circuit: if location AND genre both set, done early
  if (hasCity() && genre) return formatResult(location, genre);

  // Stage 3 — MusicBrainz (rate limit: 1 req/sec)
  await new Promise((r) => setTimeout(r, 1100));
  const mb = await fromMusicBrainz(name);
  if (!hasCity() && mb.location) {
    considerLocation(mb.location);
    console.log(`[enrich] Stage 3 (MusicBrainz) → location: "${location}"`);
  }
  if (!genre && mb.genre) {
    genre = mb.genre;
    console.log(`[enrich] Stage 3 (MusicBrainz) → genre: "${genre}"`);
  }

  if (hasCity() && genre) return formatResult(location, genre);

  // Stage 4 — Last.fm
  const lastFmKey = process.env.LASTFM_API_KEY;
  if (lastFmKey) {
    const lastfm = await fromLastFm(name, lastFmKey);
    if (!hasCity() && lastfm.location) {
      considerLocation(lastfm.location);
      console.log(`[enrich] Stage 4 (Last.fm) → location: "${location}"`);
    }
    if (!genre && lastfm.genre) {
      genre = lastfm.genre;
      console.log(`[enrich] Stage 4 (Last.fm) → genre: "${genre}"`);
    }
    if (lastfm.bio) {
      externalBio = lastfm.bio;
      externalBioSource = "lastfm";
    }
  }

  if (hasCity() && genre) return formatResult(location, genre);

  // Stage 5 — Discogs
  const discogsToken = process.env.DISCOGS_TOKEN;
  if (discogsToken) {
    const discogs = await fromDiscogs(name, discogsToken);
    if (!hasCity() && discogs.location) {
      considerLocation(discogs.location);
      console.log(`[enrich] Stage 5 (Discogs) → location: "${location}"`);
    }
    if (!genre && discogs.genre) {
      genre = discogs.genre;
      console.log(`[enrich] Stage 5 (Discogs) → genre: "${genre}"`);
    }
    // Only use Discogs bio if we don't have a Last.fm one already
    if (!externalBio && discogs.bio) {
      externalBio = discogs.bio;
      externalBioSource = "discogs";
    }
  }

  if (hasCity()) return formatResult(location, genre);

  // Stages 6 & 7 — Google → Homepage scrape
  if (!skipGoogle) {
    const apifyToken = process.env.APIFY_TOKEN;
    if (apifyToken) {
      // Prefer existing IG external URL over doing a fresh Google search
      let homepageUrl = externalUrl ?? null;
      if (!homepageUrl) {
        homepageUrl = await findHomepageViaGoogle(name, apifyToken);
        if (homepageUrl) console.log(`[enrich] Stage 6 (Google) → homepage: "${homepageUrl}"`);
      }
      if (homepageUrl) {
        considerLocation((await officialSiteHomeBase(homepageUrl, name))?.location.formatted ?? null);
        if (location) console.log(`[enrich] Stage 7 (homepage scrape) → location: "${location}"`);
      }
    }
  }

  if (!location && !genre && !externalBio) {
    console.log(`[enrich] All stages exhausted for "${name}" — no enrichment found.`);
  }

  return formatResult(location, genre);
};

// Legacy export for backwards compat with any direct location-only callers
export const resolveArtistLocation = async (
  input: LocationInput
): Promise<string | null> => {
  const result = await resolveArtistEnrichment(input);
  return result.location;
};
