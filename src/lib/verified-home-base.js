const { lookup } = require("node:dns");
const { request } = require("node:https");
const { parseLocationString, STATE_BY_NAME, COUNTRY_NAMES } = require("./location-parser");

const LOCATION_NOTE_PREFIX = "[LOCATION-VERIFIED] ";

function normalizedPlace(value) {
  const [first, second, third] = (value ?? "").split(",").map(part => part.trim());
  if (!first) return null;
  const state = STATE_BY_NAME[first.toLowerCase()];
  if (typeof state === "string" && (!second || COUNTRY_NAMES[second.toLowerCase()] === "USA") && !third) {
    return { city: null, state, country: "USA" };
  }
  const country = COUNTRY_NAMES[first.toLowerCase()];
  if (typeof country === "string" && !second) return { city: null, state: null, country };
  return parseLocationString(value);
}

function cleanCandidate(text) {
  const trimmed = text.trim().replace(/^[\p{Extended_Pictographic}\uFE0F\s]+|[\p{Extended_Pictographic}\uFE0F\s]+$/gu, "");
  const [name, region, country, ...rest] = trimmed.split(",").map(part => part.trim());
  if (rest.length || !name || !/^\p{L}+(?:[ .'’-]\p{L}+){0,4}$/u.test(name)) return null;
  if (/\b(?:from|playing|based|live|music|band|short|loud|tour|artist|and)\b/i.test(name)
    || /\b(?:central|north|south|east|west)\s+texas\b/i.test(name)) return null;
  const state = region ? STATE_BY_NAME[region.toLowerCase()] : null;
  const nation = region ? COUNTRY_NAMES[region.toLowerCase()] : null;
  if (region && typeof state !== "string" && typeof nation !== "string") return null;
  if (country && (typeof state !== "string" || COUNTRY_NAMES[country.toLowerCase()] !== "USA")) return null;
  const parsed = normalizedPlace(trimmed);
  if (!parsed?.city || !parsed.formatted) return null;
  const aliases = { atx: "austin", nyc: "new york", la: "los angeles", sf: "san francisco" };
  if ((aliases[name.toLowerCase()] ?? name.toLowerCase()) !== parsed.city.toLowerCase()) return null;
  return parsed;
}

function firstPartyHomeBase(text, allowProfileLine = false) {
  if (!text) return null;
  const candidates = [];
  const tourContext = /\b(?:tour(?:ing)?|tickets|shows?|on stage)\b/i.test(text);
  for (const line of text.split(/[\r\n|•·]/)) {
    const locationCue = line.match(/\b(?:based\s+(?:in|out\s+of)|currently\s+living\s+in|headquartered\s+in)\s+([^.!?;]{2,65})/i);
    const basedBand = line.match(/^\s*([\p{L} .'-]{2,45}(?:,\s*[\p{L} ]{2,20})?)-based\b/iu);
    const bioOrigin = allowProfileLine && line.match(/^\s*[\p{L} -]{0,40}\b(?:rock|metal|band|artist|duo|trio|rapper|music)\s+from\s+(.+)$/iu);
    const profileLine = allowProfileLine && !tourContext && line.length <= 55 ? line : null;
    const candidate = locationCue?.[1].split(/\s+(?:and|where|with|since|in the|who|is|has)\b/i)[0]
      ?? basedBand?.[1] ?? (bioOrigin ? bioOrigin[1] : null) ?? profileLine;
    if (!candidate) continue;
    const location = cleanCandidate(candidate);
    if (location) candidates.push(location);
  }
  const unique = new Map(candidates.map(location => [location.formatted.toLowerCase(), location]));
  return unique.size === 1 ? unique.values().next().value : null;
}

function compatibleCity(current, proposed) {
  if (!proposed?.city || current?.city) return false;
  return (!current?.country || current.country.toLowerCase() === proposed.country?.toLowerCase())
    && (!current?.state || current.state === proposed.state);
}

function publicIpv4(address) {
  const [a, b, c] = address.split(".").map(Number);
  return !(
    a === 0 || a === 10 || a === 127 || a >= 224
    || (a === 100 && b >= 64 && b <= 127)
    || (a === 169 && b === 254)
    || (a === 172 && b >= 16 && b <= 31)
    || (a === 192 && (b === 168 || b === 0 || (b === 88 && c === 99)))
    || (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100)))
    || (a === 203 && b === 0 && c === 113)
  );
}

function publicLookup(hostname, options, callback) {
  lookup(hostname, { family: 4, all: true }, (error, addresses) => {
    const safe = addresses?.filter(({ address }) => publicIpv4(address)) ?? [];
    if (error || safe.length === 0 || safe.length !== addresses.length) {
      callback(error ?? new Error("Website does not resolve to a public IPv4 address"));
      return;
    }
    if (options.all) callback(null, safe);
    else callback(null, safe[0].address, 4);
  });
}

function readHomepage(url, signal) {
  return new Promise((resolve, reject) => {
    const req = request(url, {
      lookup: publicLookup,
      family: 4,
      signal,
      headers: { "User-Agent": "SpectralSoundworks/1.0", Accept: "text/html" },
    }, res => {
      res.on("error", reject);
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        resolve({ redirect: res.headers.location });
        return;
      }
      if (res.statusCode !== 200 || !/^text\/html\b/i.test(res.headers["content-type"] ?? "")) {
        res.resume();
        resolve({});
        return;
      }
      let html = "";
      res.setEncoding("utf8");
      res.on("data", chunk => {
        html += chunk;
        if (html.length >= 180_000) {
          resolve({ html: html.slice(0, 180_000) });
          res.destroy();
        }
      });
      res.on("end", () => resolve({ html }));
    });
    req.on("error", reject);
    req.end();
  });
}

function isArtistWebsite(url) {
  const host = url.hostname.replace(/^www\./, "");
  return !/(?:^|\.)(?:tickettailor|ticketmaster|eventbrite|dice|bandsintown|songkick|seetickets|stubhub|instagram|facebook|linktr|tiktok|youtube|spotify|soundcloud)\./i.test(host)
    && /^\/(?:(?:about(?:-us)?|bio(?:graphy)?|home)(?:\/|\.html)?)?$/i.test(url.pathname);
}

async function officialSiteHomeBase(value, name) {
  if (!value || !name) return null;
  try {
    let url = new URL(/^https?:\/\//i.test(value) ? value : "https://" + value);
    const signal = AbortSignal.timeout(6500);
    for (let redirects = 0; redirects < 3; redirects++) {
      if (url.protocol !== "https:" || url.username || url.password || url.port
        || !isArtistWebsite(url) || url.hostname.startsWith("[") || !/[a-z]/i.test(url.hostname) || !url.hostname.includes(".")) return null;
      const { html, redirect } = await readHomepage(url, signal);
      if (redirect) {
        url = new URL(redirect, url);
        continue;
      }
      if (!html) return null;
      const text = html.replace(/<(script|style|nav|footer)[^>]*>[\s\S]*?<\/\1>/gi, " ")
        .replace(/<\/(?:p|div|section|h[1-6]|title)>|<br\s*\/?>/gi, "\n")
        .replace(/<[^>]+>/g, " ").replace(/&nbsp;|&#160;/gi, " ")
        .replace(/[ \t]+/g, " ");
      const fingerprint = str => str.normalize("NFKD").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
      const identity = fingerprint(name);
      if (identity.length < 4 || !fingerprint(text).includes(identity)) return null;
      const location = firstPartyHomeBase(text);
      if (!location) return null;
      url.search = "";
      url.hash = "";
      return { location, source: url.href };
    }
  } catch {
    return null;
  }
  return null;
}

function normalizeInstagramHandle(handle) {
  return /^@?[a-z0-9._]{2,30}$/i.test(handle ?? "") ? handle.replace(/^@/, "").toLowerCase() : null;
}

async function verifyLocationSources(artist, profile) {
  const handle = normalizeInstagramHandle(artist.instagramHandle);
  const instagram = handle ? firstPartyHomeBase(profile?.bio, true) : null;
  const website = await officialSiteHomeBase(artist.officialSiteUrl || profile?.externalUrl, artist.name);
  const conflicting = Boolean(instagram && website
    && instagram.formatted.toLowerCase() !== website.location.formatted.toLowerCase());
  const evidence = conflicting ? null : instagram
    ? { location: instagram, source: "https://www.instagram.com/" + handle + "/" }
    : website;
  return { evidence, conflicting };
}

function locationNote(location, source) {
  return LOCATION_NOTE_PREFIX + location.formatted + " · " + source;
}

module.exports = { firstPartyHomeBase, compatibleCity, officialSiteHomeBase, locationNote, LOCATION_NOTE_PREFIX, normalizedPlace, normalizeInstagramHandle, verifyLocationSources };
