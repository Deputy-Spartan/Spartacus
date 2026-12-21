"use client";

import { CollectionCheckPanel } from "../../../../components/owner/CollectionCheckPanel";
import { useOwnerGuard } from "../../../../lib/useOwnerGuard";

// Owner Only › Collection Check: who can use the desktop app. The same list
// is also a tab in Command Center.
export default function CollectionCheckOwnerPage({ params }: { params: { guildId: string } }) {
  const ownerAccess = useOwnerGuard(params.guildId);
  if (ownerAccess !== "allowed") return <p className="text-sm text-slate-500">Checking access…</p>;
  return (
    <div>
      <span className="inline-flex items-center gap-1 bg-purple-500/15 text-purple-300 text-[10.5px] font-bold uppercase tracking-wide px-2.5 py-1 rounded-full mb-2">
        🔑 Owner only
      </span>
      <h1 className="text-2xl font-bold mb-1">🎯 ROB RUN Tool control hub</h1>
      <p className="text-slate-400 mb-6 max-w-3xl">
        Who has the app, who's using it, downloads, speed and problems, plus controls for every copy. Anyone can download it from{" "}
        <a href="/rob-run-tool" target="_blank" className="text-neon-blue hover:underline">
          spartc.us/rob-run-tool
        </a>
        , but it only works for people you switch on here.
      </p>
      <CollectionCheckPanel guildId={params.guildId} />
    </div>
  );
}
