"use client";

import { PageGuideButton } from "../../../../components/nav/PageGuideButton";
import { InfoPostsSection } from "../../../../components/gameIntel/InfoPostsSection";

// Posts & Stats › Info Board: posts with headings and the words under them,
// and an optional timer, that picked roles update right from Discord.
export default function InfoBoardPage({ params }: { params: { guildId: string } }) {
  const guildId = params.guildId;
  return (
    <div>
      <div className="flex items-start justify-between gap-3 mb-5">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold">📌 Info Board</h1>
          <p className="text-slate-400 text-sm mt-1">A post with headings and the words under them, and a timer if you want one. People with the roles you pick tap ✏️ Update in Discord to change it. Use it for anything: your server, events, raids, rules.</p>
        </div>
        <PageGuideButton guildId={guildId} inline />
      </div>
      <InfoPostsSection guildId={guildId} />
    </div>
  );
}
