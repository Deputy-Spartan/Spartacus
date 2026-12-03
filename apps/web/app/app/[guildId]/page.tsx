"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { getToken } from "../../../lib/api";
import { Shell } from "../../../components/mobileApp/Shell";

export default function AppGuildPage({ params }: { params: { guildId: string } }) {
  const router = useRouter();
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!getToken()) router.replace("/app");
    else setReady(true);
  }, [router]);
  if (!ready) return <div className="ma" />;
  return <Shell guildId={params.guildId} />;
}
