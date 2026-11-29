"use client";

import { useParams } from "next/navigation";
import type { DiscordMemberOption } from "../../lib/api";
import { discordAvatarUrl, isDiscordId, memberLabel, useDiscordMembers } from "../../lib/discordMembers";

// A Discord member the way Discord shows them: their avatar, then their name.
// Give it an id (it looks them up) or a member you already have.

const SIZES = { xs: 16, sm: 20, md: 28, lg: 36 } as const;

export function DiscordAvatar({
  userId,
  avatar,
  name,
  size = "sm",
  color,
  className,
  ring,
}: {
  userId?: string | null;
  avatar?: string | null;
  name?: string;
  size?: keyof typeof SIZES;
  color?: string; // background for the letter when there's no account
  className?: string;
  ring?: string; // a colored ring around the picture
}) {
  const px = SIZES[size];
  if (isDiscordId(userId)) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={discordAvatarUrl(userId, avatar, px <= 20 ? 32 : 64)} alt="" width={px} height={px} loading="lazy" className={`rounded-full shrink-0 bg-base-800 object-cover ${className ?? ""}`} style={{ width: px, height: px, boxShadow: ring ? `0 0 0 2px ${ring}` : undefined }} />
    );
  }
  return (
    <span className={`rounded-full grid place-items-center font-extrabold text-slate-950 shrink-0 ${className ?? ""}`} style={{ width: px, height: px, fontSize: Math.round(px * 0.45), background: color ?? "#64748b" }} aria-hidden>
      {name?.trim()[0]?.toUpperCase() ?? "?"}
    </span>
  );
}

// Just the avatar for a member id, looked up like DiscordUser. Without an id
// (or while loading) it shows the first letter on `color`.
export function MemberAvatar({ userId, name, color, size = "sm", ring, guildId: gid }: { userId?: string | null; name: string; color?: string; size?: keyof typeof SIZES; ring?: boolean; guildId?: string }) {
  const params = useParams<{ guildId?: string }>();
  const looked = useDiscordMembers(gid ?? params?.guildId, [userId]);
  const m = userId ? looked[userId] : undefined;
  const known = isDiscordId(userId) && !!m; // undefined = still loading, null = not in the server
  return (
    <DiscordAvatar
      userId={known ? userId : null}
      avatar={m?.avatar}
      name={name}
      size={size}
      color={color}
      ring={ring && known ? color : undefined}
    />
  );
}

export function DiscordUser({
  userId,
  member,
  guildId: gid,
  fallback,
  size = "sm",
  className,
  nameClassName,
}: {
  userId: string | null | undefined;
  member?: DiscordMemberOption | null;
  guildId?: string;
  fallback?: string; // shown while loading or if they left
  size?: keyof typeof SIZES;
  className?: string;
  nameClassName?: string;
}) {
  const params = useParams<{ guildId?: string }>();
  const guildId = gid ?? params?.guildId;
  const looked = useDiscordMembers(member ? undefined : guildId, [userId]);
  const m = member ?? (userId ? looked[userId] : undefined);
  const name = memberLabel(m, fallback ?? (userId ? "Unknown member" : "Nobody"));
  return (
    <span className={`inline-flex items-center gap-1.5 min-w-0 align-middle ${className ?? ""}`} title={userId ?? undefined}>
      <DiscordAvatar userId={m ? userId : null} avatar={m?.avatar} name={name} size={size} />
      <span className={`truncate ${nameClassName ?? ""}`}>{name}</span>
    </span>
  );
}
