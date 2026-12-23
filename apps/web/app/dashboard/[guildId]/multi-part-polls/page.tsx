"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

// Multi-part polls now live on the Polls page, in their own tab.
export default function MultiPartPollsMoved({ params }: { params: { guildId: string } }) {
  const router = useRouter();
  useEffect(() => {
    router.replace(`/dashboard/${params.guildId}/polls?tab=multi`);
  }, [router, params.guildId]);
  return <p className="text-sm text-slate-500">Multi-part polls moved to the Polls page. Taking you there…</p>;
}