"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { refreshInstagramPostsAction } from "./actions";

export function RefreshInstagramButton({
  leadId,
  hasHandle,
}: {
  leadId: string;
  hasHandle: boolean;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [feedback, setFeedback] = useState<{ ok: boolean; message: string } | null>(null);

  const handleClick = () => {
    setFeedback(null);
    startTransition(async () => {
      try {
        const res = await refreshInstagramPostsAction(leadId);
        setFeedback(res);
        router.refresh();
      } catch (err) {
        setFeedback({
          ok: false,
          message: err instanceof Error ? err.message : "Refresh failed.",
        });
      }
    });
  };

  return (
    <div className="flex items-center gap-2">
      {feedback && (
        <span
          className={`text-[10px] font-medium tracking-normal max-w-[200px] truncate ${
            feedback.ok ? "text-emerald-400" : "text-rose-400"
          }`}
          title={feedback.message}
        >
          {feedback.message}
        </span>
      )}
      <button
        type="button"
        onClick={handleClick}
        disabled={isPending || !hasHandle}
        title={hasHandle ? "Refresh Instagram data" : "No Instagram handle set"}
        className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-white/10 bg-white/3 text-[10px] font-bold uppercase tracking-widest text-white/40 hover:text-accent hover:border-accent/30 hover:bg-accent/5 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
      >
        <svg
          xmlns="http://www.w3.org/2000/svg"
          width="11"
          height="11"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={isPending ? "animate-spin" : ""}
        >
          <path d="M21 2v6h-6" />
          <path d="M3 12a9 9 0 0 1 15-6.7L21 8" />
          <path d="M3 22v-6h6" />
          <path d="M21 12a9 9 0 0 1-15 6.7L3 16" />
        </svg>
        {isPending ? "Refreshing..." : "Refresh"}
      </button>
    </div>
  );
}
