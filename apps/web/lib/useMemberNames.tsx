"use client";

import { DiscordUser } from "../components/ui/DiscordUser";
import { memberLabel, useDiscordMembers } from "./discordMembers";

// Resolves user ids to names and avatars in one batched call.
// `displayName(id)` is plain text; `user(id)` is the avatar + name, the way Discord shows people.
// Falls back to the id if Discord lookup fails (e.g. the member left the server).
export function useMemberNames(guildId: string, userIds: string[]) {
  const members = useDiscordMembers(guildId, userIds);

  function displayName(userId: string): string {
    return memberLabel(members[userId], userId);
  }

  function user(userId: string | null | undefined, opts?: { size?: "xs" | "sm" | "md" | "lg"; className?: string }) {
    if (!userId) return null;
    return <DiscordUser guildId={guildId} userId={userId} member={members[userId] ?? undefined} fallback={userId} size={opts?.size ?? "sm"} className={opts?.className} />;
  }

  return { displayName, user };
}
