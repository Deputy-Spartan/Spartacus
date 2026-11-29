"use client";

import { ModuleHeader } from "../../../../components/ui/ModuleHeader";
import { StreamSchedule } from "../../../../components/streamSchedule/StreamSchedule";

export default function StreamSchedulePage({ params }: { params: { guildId: string } }) {
  return (
    <div>
      <ModuleHeader
        guildId={params.guildId}
        moduleKey="STREAM_SCHEDULE"
        title="Stream Schedule"
        description="Set up each streamer once, then plan up to a month of streams in a few taps. The schedule posts in Discord and keeps itself up to date."
      />
      <StreamSchedule guildId={params.guildId} />
    </div>
  );
}
