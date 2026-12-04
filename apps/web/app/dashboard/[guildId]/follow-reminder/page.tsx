"use client";

import { FollowReminderEditor } from "../../../../components/streaming/FollowReminderEditor";

// Streaming › Follow Reminder.
export default function FollowReminderPage({ params }: { params: { guildId: string } }) {
  return <FollowReminderEditor guildId={params.guildId} />;
}