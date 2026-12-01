export const dynamic = "force-dynamic";
import { after, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { fetchInstagramProfilesBatch } from "@/lib/instagram";
import { normalizeInstagramHandle, normalizedPlace, verifyLocationSources } from "@/lib/verified-home-base";
import { applyVerifiedLocation } from "@/lib/apply-verified-location";

import { matchesDiscoveredProfile, searchArtistSources } from "@/lib/discover-location-sources";
import { LeadIngestService, type LeadPayload } from "@/lib/lead-ingest-service";

const pendingLocationChecks = new Set<string>();
let locationDrain: Promise<void> | undefined;

async function drainLocationChecks() {
  // Batch imports arrive as separate requests. Let them share the same lookups.
  await new Promise(resolve => setTimeout(resolve, 750));
  while (pendingLocationChecks.size) {
    const ids = [...pendingLocationChecks].slice(0, 20);
    ids.forEach(id => pendingLocationChecks.delete(id));
    try {
      const rows = await prisma.artist.findMany({ where: { id: { in: ids }, city: null } });
      const artists = rows.filter(artist => !normalizedPlace(artist.location)?.city);
      const unlinked = artists.filter(artist => !artist.instagramHandle && !artist.officialSiteUrl);
      const discovered = await searchArtistSources(unlinked).catch(error => {
        console.warn("[LOCATION_SOURCE_SEARCH]", error.message);
        return new Map();
      });
      const candidates = artists.map(artist => {
        const match = discovered.get(artist.name);
        return {
          artist,
          handle: normalizeInstagramHandle(artist.instagramHandle || match?.instagramHandle),
          website: artist.officialSiteUrl || match?.officialSiteUrl,
        };
      });
      const handles = candidates.flatMap(item => item.handle ? [item.handle] : []);
      const profiles = await fetchInstagramProfilesBatch(handles, 20);
      await Promise.allSettled(candidates.map(async ({ artist, handle, website }) => {
        let profile = handle ? profiles.get(handle) : undefined;
        if (profile && !artist.instagramHandle && !matchesDiscoveredProfile(artist.name, profile)) profile = undefined;
        const { evidence } = await verifyLocationSources({
          ...artist, instagramHandle: handle, officialSiteUrl: website,
        }, profile);
        if (evidence) await applyVerifiedLocation(prisma, artist, evidence);
      })).then(results => {
        for (const result of results) {
          if (result.status === "rejected") console.error("[LOCATION_VERIFICATION]", result.reason);
        }
      });
    } catch (error) {
      console.error("[LOCATION_VERIFICATION]", error);
    }
  }
}

function queueLocationVerification(artistId: string) {
  after(async () => {
    pendingLocationChecks.add(artistId);
    locationDrain ??= drainLocationChecks().finally(() => { locationDrain = undefined; });
    await locationDrain;
  });
}

export async function POST(request: Request) {
  try {
    const payload: LeadPayload = await request.json();
    const service = new LeadIngestService();
    const result = await service.ingestLead(payload);
    if (payload.isDiscoveryImport) queueLocationVerification(result.artistId);
    
    return NextResponse.json({ 
      success: true, 
      ...result 
    }, { status: 200 });
  } catch (error: any) {
    console.error("[INGEST_ROUTE_ERROR]:", error);
    return NextResponse.json({ 
      success: false, 
      error: error.message || "Internal Server Error" 
    }, { status: 500 });
  }
}
