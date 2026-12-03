async function isLeadInPortfolioCampaign(db, leadId) {
  const membership = await db.outreachAttempt.findFirst({
    where: { leadId, campaign: { type: "PORTFOLIO_BUILDING", status: "ACTIVE" } },
    select: { id: true },
  });
  return Boolean(membership);
}

async function assertPortfolioMembership(db, leadId, expected) {
  if (await isLeadInPortfolioCampaign(db, leadId) !== expected) {
    throw new Error("Portfolio campaign membership changed during generation. Generate again.");
  }
}

async function replaceReachoutDrafts(db, leadId, output, portfolioOffer, note) {
  const drafts = [
    { tone: "IG A", body: output.IG_A },
    { tone: "IG B", body: output.IG_B },
  ];
  if (output.EMAIL_A && output.EMAIL_B) {
    drafts.push({ tone: "Email A", body: output.EMAIL_A }, { tone: "Email B", body: output.EMAIL_B });
  }

  return db.$transaction(async (tx) => {
    await assertPortfolioMembership(tx, leadId, portfolioOffer);
    await tx.messageDraft.deleteMany({ where: { leadId, source: "reachout", selected: false } });
    await tx.messageDraft.createMany({
      data: drafts.map(({ tone, body }) => ({ leadId, tone, body: body.trim(), source: "reachout", selected: false })),
    });
    await tx.activity.create({ data: { leadId, type: "NOTE", note } });
    return drafts.length;
  }, { isolationLevel: "Serializable" });
}

module.exports = { isLeadInPortfolioCampaign, assertPortfolioMembership, replaceReachoutDrafts };
