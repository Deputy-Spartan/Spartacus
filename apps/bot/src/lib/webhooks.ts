import { ChannelType, type GuildBasedChannel, type Webhook } from "discord.js";

// One Spartacus webhook per channel, used to post "as" a member (moving
// and copying messages). Threads use their parent channel's webhook.
const HOOK_NAME = "Spartacus Mover";
const cache = new Map<string, Webhook>();

export async function moverHook(channel: GuildBasedChannel): Promise<{ hook: Webhook; threadId?: string } | null> {
  const base = channel.isThread() ? channel.parent : channel;
  if (!base || !("fetchWebhooks" in base) || base.type === ChannelType.GuildForum || base.type === ChannelType.GuildMedia) return null;
  const threadId = channel.isThread() ? channel.id : undefined;
  const hit = cache.get(base.id);
  if (hit) return { hook: hit, threadId };
  const hooks = await base.fetchWebhooks().catch(() => null);
  if (!hooks) return null;
  const me = base.client.user.id;
  const hook = hooks.find((h) => h.owner?.id === me && h.name === HOOK_NAME) ?? (await base.createWebhook({ name: HOOK_NAME, reason: "Move / copy messages" }).catch(() => null));
  if (!hook) return null;
  cache.set(base.id, hook);
  return { hook, threadId };
}

export function forgetHook(channelId: string) {
  cache.delete(channelId);
}
