import { describe, it, expect, vi, beforeEach } from 'vitest';
import { LeadIngestService, LeadPayload } from './lead-ingest-service';
import { prisma } from './prisma';
import { LeadEnrichmentService } from './lead-enrichment-service';

vi.mock('./prisma', () => ({
  prisma: {
    artist: {
      findFirst: vi.fn(),
      findMany: vi.fn().mockResolvedValue([]),
      create: vi.fn(),
      update: vi.fn(),
    },
    lead: {
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    release: {
      upsert: vi.fn(),
      create: vi.fn(),
    },
    instagramPost: {
      upsert: vi.fn(),
      create: vi.fn(),
    },
    messageDraft: {
      createMany: vi.fn(),
    },
    activity: {
      createMany: vi.fn(),
    },
  },
}));

describe('LeadIngestService', () => {
  let service: LeadIngestService;

  beforeEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
    (prisma.artist.findMany as any).mockResolvedValue([]);
    service = new LeadIngestService();
  });

  it('should throw error if artist name is missing', async () => {
    const payload: any = { artist: { name: '' } };
    await expect(service.ingestLead(payload)).rejects.toThrow('artist.name is missing or invalid after cleaning');
  });

  it('should create a new artist and lead if none exist', async () => {
    const payload: any = {
      artist: { name: 'Test Artist' },
      lead: { status: 'NEW' }
    };
    
    (prisma.artist.findFirst as any).mockResolvedValue(null);
    (prisma.artist.create as any).mockResolvedValue({ id: 'artist-123' });
    (prisma.lead.findFirst as any).mockResolvedValue(null);
    (prisma.lead.create as any).mockResolvedValue({ id: 'lead-123' });

    const result = await service.ingestLead(payload);
    expect(result).toEqual({ artistId: 'artist-123', leadId: 'lead-123' });
  });

  it('skips a deleted artist when rediscovered without creating another lead', async () => {
    (prisma.artist.findMany as any).mockResolvedValueOnce([{
      name: 'Test Artist',
      instagramHandle: 'testartist',
      spotifyArtistId: null,
    }]);

    await expect(service.ingestLead({
      isDiscoveryImport: true,
      artist: { name: 'Test Artist', instagramHandle: 'testartist' },
      lead: { status: 'NEW' },
    })).rejects.toThrow('permanently deleted');

    expect(prisma.artist.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ leadSuppressedAt: { not: null } }),
    }));
    expect(prisma.lead.create).not.toHaveBeenCalled();
    expect(prisma.artist.update).not.toHaveBeenCalled();
  });

  it('blocks a renamed artist when the Instagram handle matches', async () => {
    (prisma.artist.findMany as any).mockResolvedValueOnce([{
      name: 'Former Name', instagramHandle: 'sameband', spotifyArtistId: null,
    }]);
    await expect(service.ingestLead({ artist: { name: 'New Name', instagramHandle: '@SameBand' } }))
      .rejects.toThrow('permanently deleted');
    expect(prisma.lead.create).not.toHaveBeenCalled();
  });

  it('blocks rediscovery when enrichment reveals the deleted artist Spotify ID', async () => {
    (prisma.artist.findMany as any)
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{
        name: 'Old Name', instagramHandle: null, spotifyArtistId: 'spotify-123',
      }]);
    vi.spyOn(LeadEnrichmentService.prototype, 'enrich').mockResolvedValue({
      instagramHandle: null, spotifyArtistId: 'spotify-123',
    } as any);
    await expect(service.ingestLead({ artist: { name: 'New Name' } }))
      .rejects.toThrow('permanently deleted');
    expect(prisma.artist.findMany).toHaveBeenCalledTimes(2);
    expect(prisma.artist.create).not.toHaveBeenCalled();
    expect(prisma.lead.create).not.toHaveBeenCalled();
  });

  it('does not suppress a distinct artist with the same name and a different handle', async () => {
    (prisma.artist.findMany as any).mockResolvedValue([{
      name: 'Shared Name', instagramHandle: 'firstband', spotifyArtistId: null,
    }]);
    (prisma.artist.findFirst as any).mockResolvedValue(null);
    (prisma.artist.create as any).mockResolvedValue({ id: 'second-artist' });
    (prisma.lead.findFirst as any).mockResolvedValue(null);
    (prisma.lead.create as any).mockResolvedValue({ id: 'second-lead' });
    vi.spyOn(LeadEnrichmentService.prototype, 'enrich').mockResolvedValue({
      instagramHandle: null, spotifyArtistId: null,
    } as any);

    const result = await service.ingestLead({
      artist: { name: 'Shared Name', instagramHandle: 'secondband' },
      skipApifyDiscovery: true, skipInstagramFetch: true, skipSpotifyFetch: true,
    });
    expect(result).toEqual({ artistId: 'second-artist', leadId: 'second-lead' });
  });
});
