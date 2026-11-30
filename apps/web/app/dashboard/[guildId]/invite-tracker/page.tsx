"use client";

import { ModuleHeader } from "../../../../components/ui/ModuleHeader";
import { InviteTracker } from "../../../../components/inviteTracker/InviteTracker";

export default function InviteTrackerPage({ params }: { params: { guildId: string } }) {
  return (
    <div>
      <ModuleHeader
        guildId={params.guildId}
        moduleKey="INVITE_TRACKING"
        title="Invite Tracker"
        description="See who brings people in and who stays. Set goals, and Spartacus rewards members by itself: roles, coins or giveaway entries."
      />
      <InviteTracker guildId={params.guildId} />
    </div>
  );
}
