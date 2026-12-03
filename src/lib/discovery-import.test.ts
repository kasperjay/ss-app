import { describe, it, expect, vi } from "vitest";
vi.mock("./prisma", () => ({ prisma: {
  artist: { findFirst: vi.fn(async () => null), create: vi.fn(async ({data}) => ({...data,id:"artist"})) },
  lead: { findFirst: vi.fn(async () => ({id:"lead",status:"CONTACTED"})), update: vi.fn(async () => ({id:"lead"})) },
} }));
vi.mock("./lead-enrichment-service", () => ({ LeadEnrichmentService: class { enrich() { throw new Error("External enrichment during discovery"); } } }));
vi.mock("./accent-palette", () => ({ extractAccentFromImage: () => { throw new Error("Remote image fetch"); } }));
vi.mock("./email", () => ({ discoverEmailsFromUrls: () => { throw new Error("Website scrape"); }, extractEmailsFromTextSafe: () => [], mergeEmails: () => [] }));
vi.mock("./location", () => ({ resolveArtistEnrichment: () => { throw new Error("External location lookup"); } }));
vi.mock("./scoring", () => ({ scoreLead: vi.fn(async () => {}) }));
import { LeadIngestService } from "./lead-ingest-service";
import { prisma } from "./prisma";
describe("Discovery bulk import", () => {
  it("saves 150 discoveries without remote enrichment and preserves contacted status", async () => {
    const service = new LeadIngestService();
    for (let n=0;n<150;n++) {
      await expect(service.ingestLead({isDiscoveryImport:true, artist:{name:"Artist "+n,instagramHandle:"artist"+n,spotifyImageUrl:"https://example.com/image.png",officialSiteUrl:"https://example.com"},lead:{status:"NEW"}})).resolves.toEqual({artistId:"artist",leadId:"lead"});
    }
    expect(prisma.artist.create).toHaveBeenCalledTimes(150);
    expect(prisma.lead.update).toHaveBeenLastCalledWith(expect.objectContaining({data:expect.objectContaining({status:undefined})}));
  });
});
