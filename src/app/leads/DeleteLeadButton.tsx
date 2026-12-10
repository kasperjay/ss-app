"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { deleteLead } from "./[id]/actions";

export function DeleteLeadButton({
  leadId,
  artistName,
  fromDetail = false,
}: {
  leadId: string;
  artistName: string;
  fromDetail?: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function handleDelete() {
    const confirmed = window.confirm(
      `Permanently delete the lead for ${artistName}?\n\nThis removes all leads for the artist, including drafts, activity, outreach history, replies, and sequences. Future discoveries of this artist will be skipped. It cannot be undone. The artist profile and projects remain.`
    );
    if (!confirmed) return;

    setError(null);
    startTransition(async () => {
      try {
        const result = await deleteLead(leadId);
        if (!result.ok) {
          setError(result.error);
          return;
        }
        if (fromDetail) router.replace("/leads");
        else router.refresh();
      } catch {
        setError("Could not delete this lead. Please try again.");
      }
    });
  }

  return (
    <div className="flex flex-col items-start gap-1">
      <button
        type="button"
        onClick={handleDelete}
        disabled={pending}
        aria-label={`Permanently delete lead for ${artistName}`}
        className="text-xs font-bold uppercase tracking-[0.2em] text-rose-400/70 hover:text-rose-300 transition-colors px-3 py-2 rounded-xl hover:bg-rose-500/10 cursor-pointer disabled:opacity-50 disabled:cursor-wait"
      >
        {pending ? "Deleting…" : "Delete"}
      </button>
      {error && <span role="alert" className="text-xs text-rose-300 max-w-64">{error}</span>}
    </div>
  );
}
