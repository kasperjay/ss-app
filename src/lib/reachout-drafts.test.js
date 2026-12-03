const test = require("node:test");
const assert = require("node:assert/strict");
const { replaceReachoutDrafts } = require("./reachout-drafts");

const output = { IG_A: "First draft", IG_B: "Second draft" };

test("a campaign mismatch leaves the existing draft set untouched", async () => {
  const db = {
    $transaction: (run) => run({
      outreachAttempt: { findFirst: async () => null },
      messageDraft: { deleteMany: () => assert.fail("Drafts must survive a campaign mismatch") },
    }),
  };
  await assert.rejects(replaceReachoutDrafts(db, "lead-1", output, true, "note"), /membership changed/);
});

test("replacement writes and activity share one serializable transaction", async () => {
  const calls = [];
  const tx = {
    outreachAttempt: { findFirst: async ({ where }) => {
      assert.deepEqual(where, {
        leadId: "lead-1",
        campaign: { type: "PORTFOLIO_BUILDING", status: "ACTIVE" },
      });
      return null;
    } },
    messageDraft: {
      deleteMany: async ({ where }) => {
        calls.push("delete");
        assert.deepEqual(where, { leadId: "lead-1", source: "reachout", selected: false });
      },
      createMany: async ({ data }) => {
        calls.push("insert");
        assert.equal(data.length, 2);
        assert.ok(data.every((draft) => draft.leadId === "lead-1" && draft.source === "reachout" && !draft.selected));
      },
    },
    activity: { create: async () => { calls.push("activity"); throw new Error("write failed"); } },
  };
  const db = { $transaction: (run, options) => {
    assert.equal(options.isolationLevel, "Serializable");
    return run(tx);
  } };
  await assert.rejects(replaceReachoutDrafts(db, "lead-1", output, false, "note"), /write failed/);
  assert.deepEqual(calls, ["delete", "insert", "activity"]);
});
