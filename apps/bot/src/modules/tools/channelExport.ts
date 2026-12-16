import type { Collection, Message, TextBasedChannel } from "discord.js";

// Channel export: a channel's messages as one HTML page that opens in any browser.

const MAX_BYTES = 9 * 1024 * 1024; // under Discord's upload limit for unboosted servers

export const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function renderText(m: Message) {
  let t = escapeHtml(m.content);
  t = t.replace(/&lt;@!?(\d+)&gt;/g, (_, id) => `@${escapeHtml(m.mentions.users.get(id)?.username ?? id)}`);
  t = t.replace(/&lt;#(\d+)&gt;/g, (_, id) => `#${escapeHtml((m.guild?.channels.cache.get(id)?.name) ?? id)}`);
  t = t.replace(/&lt;@&amp;(\d+)&gt;/g, (_, id) => `@${escapeHtml(m.guild?.roles.cache.get(id)?.name ?? id)}`);
  t = t.replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1">$1</a>');
  return t.replace(/\n/g, "<br>");
}

export function renderMessage(m: Message) {
  const when = new Date(m.createdTimestamp).toISOString().replace("T", " ").slice(0, 16);
  const name = escapeHtml(m.member?.displayName ?? m.author.username);
  const parts = [`<div class="m"><img src="${escapeHtml(m.author.displayAvatarURL({ size: 64 }))}" alt=""><div><b>${name}</b> <span>${when} UTC${m.editedTimestamp ? " (edited)" : ""}</span>`];
  if (m.reference?.messageId) parts.push(`<div class="r">↪ reply</div>`);
  if (m.content) parts.push(`<p>${renderText(m)}</p>`);
  for (const e of m.embeds) {
    parts.push(`<div class="e">${e.title ? `<b>${escapeHtml(e.title)}</b><br>` : ""}${e.description ? escapeHtml(e.description).replace(/\n/g, "<br>") : ""}${e.fields.map((f) => `<br><b>${escapeHtml(f.name)}</b>: ${escapeHtml(f.value)}`).join("")}</div>`);
  }
  for (const a of m.attachments.values()) {
    parts.push(a.contentType?.startsWith("image/") ? `<a href="${escapeHtml(a.url)}"><img class="i" src="${escapeHtml(a.url)}" alt="${escapeHtml(a.name)}"></a>` : `<a href="${escapeHtml(a.url)}">📎 ${escapeHtml(a.name)}</a>`);
  }
  if (m.reactions.cache.size) parts.push(`<div class="x">${m.reactions.cache.map((r) => `${escapeHtml(r.emoji.name ?? "?")} ${r.count}`).join(" · ")}</div>`);
  parts.push("</div></div>");
  return parts.join("");
}

export async function exportChannelHtml(channel: TextBasedChannel & { name?: string }, limit: number) {
  const all: Message[] = [];
  let before: string | undefined;
  while (all.length < limit) {
    const batch: Collection<string, Message> | null = await channel.messages.fetch({ limit: Math.min(100, limit - all.length), before }).catch(() => null);
    if (!batch) {
      if (!all.length) return null;
      break;
    }
    if (!batch.size) break;
    all.push(...batch.values());
    before = batch.last()!.id;
    if (batch.size < 100) break;
  }
  all.reverse();
  const title = escapeHtml(`#${channel.name ?? "channel"}`);
  const head = `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title><style>
body{background:#313338;color:#dbdee1;font:15px/1.45 system-ui,sans-serif;margin:0;padding:24px}
h1{color:#fff;font-size:22px}a{color:#00a8fc}.m{display:flex;gap:12px;padding:6px 0}.m>img{width:40px;height:40px;border-radius:50%}
.m b{color:#fff}.m span{color:#949ba4;font-size:12px}.m p{margin:2px 0}.e{border-left:4px solid #f97316;background:#2b2d31;padding:8px 12px;margin:4px 0;border-radius:4px}
.i{max-width:400px;max-height:300px;border-radius:6px;display:block;margin-top:4px}.r,.x{color:#949ba4;font-size:12px}</style></head><body>
<h1>${title}</h1><p>${all.length} messages, saved ${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC by Spartacus.</p>`;
  let body = "";
  let count = 0;
  let cut = false;
  for (const m of all) {
    const html = renderMessage(m);
    if (head.length + body.length + html.length > MAX_BYTES) {
      cut = true;
      break;
    }
    body += html;
    count++;
  }
  const safeName = (channel.name ?? "channel").replace(/[^\w-]+/g, "-").slice(0, 60) || "channel";
  return { file: Buffer.from(`${head}${body}</body></html>`, "utf8"), name: `${safeName}.html`, count, cut };
}
