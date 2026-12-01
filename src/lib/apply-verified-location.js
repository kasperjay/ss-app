const { isAustinVenue } = require("./location-parser");
const { calculateLeadScoreFromData } = require("./scoring-core");
const { isNonLocalWithPastGigOnly } = require("./show-parser");
const { compatibleCity, locationNote, normalizedPlace } = require("./verified-home-base");

async function applyVerifiedLocation(prisma, artist, evidence) {
  const { location, source } = evidence;
  if (artist.city || !compatibleCity(normalizedPlace(artist.location), location)) return null;
  return prisma.$transaction(async tx => {
    const update = await tx.artist.updateMany({
      where: { id: artist.id, updatedAt: artist.updatedAt, city: artist.city, location: artist.location },
      data: { location: location.formatted, city: location.city, state: location.state, country: location.country },
    });
    if (!update.count) return null;
    const updatedArtist = await tx.artist.findUniqueOrThrow({ where: { id: artist.id } });
    const [leads, releaseCount, analyses] = await Promise.all([
      tx.lead.findMany({
        where: { artistId: artist.id },
        include: { activities: { select: { note: true, createdAt: true }, orderBy: { createdAt: "desc" }, take: 10 } },
      }),
      tx.release.count({ where: { artistId: artist.id } }),
      tx.trackAnalysis.findMany({
        where: { release: { artistId: artist.id } },
        select: { moods: true, themes: true, rating: true },
      }),
    ]);
    const analysisStats = analyses.length ? {
      uniqueMoods: new Set(analyses.flatMap(a => a.moods)).size,
      uniqueThemes: new Set(analyses.flatMap(a => a.themes)).size,
      maturityRatings: [...new Set(analyses.map(a => a.rating).filter(Boolean))],
      hasAnalysis: true,
    } : undefined;
    for (const lead of leads) {
      const scoredArtist = {
        ...updatedArtist,
        hasAustinVenueTie: !isNonLocalWithPastGigOnly({ ...lead, artist: updatedArtist })
          && lead.activities.some(activity => isAustinVenue(activity.note)),
      };
      const score = calculateLeadScoreFromData(scoredArtist, releaseCount, analysisStats, {
        level: lead.productionNeedLevel,
        evidence: Array.isArray(lead.productionNeedEvidence) ? lead.productionNeedEvidence : [],
        approvedAt: lead.productionNeedApprovedAt,
      });
      await tx.lead.update({
        where: { id: lead.id },
        data: { score: score.totalScore, scoreRationale: score.scoreRationale },
      });
      await tx.activity.create({
        data: { leadId: lead.id, type: "NOTE", note: locationNote(location, source) },
      });
    }
    return leads.length;
  });
}

module.exports = { applyVerifiedLocation };
