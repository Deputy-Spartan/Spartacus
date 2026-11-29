import { Router, type Request } from "express";
import { prisma } from "@spartacus/db";
import {
  CALENDAR_LOOKS,
  CALENDAR_THEMES,
  SCHEDULE_PLATFORM_NAMES,
  addDaysIso,
  cleanScheduleLook,
  cleanSlotPlatforms,
  isValidTimezone,
  scheduleFeedUrl,
  scheduleOccurrences,
  todayIn,
  type CalendarLook,
  type ScheduleLook,
} from "@spartacus/shared";
import type { StreamSlot } from "@prisma/client";
import { getBotClient } from "../lib/botClient";

// Stream Schedule, public (no login): the full calendar page that "Open full
// calendar" opens, and the calendar feed phones subscribe to (Google, Apple,
// Outlook). Only for servers with the module on.
const router = Router();

export function publicApiBase(req: Request): string {
  if (process.env.API_PUBLIC_URL) return process.env.API_PUBLIC_URL.replace(/\/+$/, "");
  // The same fallback as the bot's links: the Discord login callback's address.
  try {
    return new URL(process.env.DISCORD_REDIRECT_URI ?? "").origin;
  } catch {
    const proto = req.get("x-forwarded-proto")?.split(",")[0] || req.protocol;
    return `${proto}://${req.get("host")}`;
  }
}

export interface LoadedSchedule {
  tz: string;
  slots: StreamSlot[];
  colors: Map<string, string>;
  name: string;
  look: ScheduleLook;
  theme: CalendarLook;
}

export async function loadSchedule(guildId: string, requireOn = true): Promise<LoadedSchedule | null> {
  if (!/^\d{15,25}$/.test(guildId)) return null;
  if (requireOn) {
    const on = await prisma.moduleToggle.findUnique({ where: { guildId_key: { guildId, key: "STREAM_SCHEDULE" } } });
    if (!on?.enabled) return null;
  }
  const [config, slots, streamers, guild] = await Promise.all([
    prisma.streamExtrasConfig.findUnique({ where: { guildId } }),
    prisma.streamSlot.findMany({ where: { guildId } }),
    prisma.scheduleStreamer.findMany({ where: { guildId }, select: { id: true, color: true } }),
    prisma.guild.findUnique({ where: { id: guildId }, select: { name: true } }),
  ]);
  const tz = config && isValidTimezone(config.scheduleTimezone) ? config.scheduleTimezone : "UTC";
  const name = getBotClient()?.guilds.cache.get(guildId)?.name ?? guild?.name ?? "Stream";
  const theme = ((CALENDAR_LOOKS as readonly string[]).includes(config?.scheduleCalendarLook ?? "") ? config!.scheduleCalendarLook : "steel") as CalendarLook;
  return { tz, slots, colors: new Map(streamers.map((s) => [s.id, s.color])), name, look: cleanScheduleLook(config?.scheduleLook), theme };
}

// ---- The phone calendar feed (.ics) ----
const icsText = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
const icsTime = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
// Lines over 75 characters are folded onto the next line starting with a space.
const fold = (line: string) => {
  const out: string[] = [];
  for (let i = 0; i < line.length; i += 73) out.push((i ? " " : "") + line.slice(i, i + 73));
  return out.join("\r\n");
};

router.get("/public/schedule/:guildId/calendar.ics", async (req, res) => {
  const s = await loadSchedule(req.params.guildId);
  if (!s) return res.status(404).type("text/plain").send("This server's stream schedule isn't public.");
  const from = addDaysIso(todayIn(s.tz), -14);
  const occ = scheduleOccurrences(s.slots, s.tz, from, 14 + 90);
  const now = icsTime(new Date());
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Spartacus//Stream Schedule//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${icsText(`${s.name} streams`)}`,
    "X-WR-CALDESC:Stream schedule from Discord (Spartacus)",
    "REFRESH-INTERVAL;VALUE=DURATION:PT1H",
    "X-PUBLISHED-TTL:PT1H",
  ];
  for (const o of occ) {
    const end = new Date(o.at.getTime() + o.slot.durationMin * 60_000);
    const links = cleanSlotPlatforms(o.slot.platforms).filter((p) => p.link);
    const summary = `🔴 ${o.slot.streamer} live${o.slot.streamTitle ? `: ${o.slot.streamTitle}` : o.slot.title ? `: ${o.slot.title}` : ""}`;
    const details = [o.slot.title ? `Playing ${o.slot.title}` : "", o.slot.message ?? "", ...links.map((p) => `${SCHEDULE_PLATFORM_NAMES[p.platform]}: ${p.link}`)].filter(Boolean).join("\n");
    lines.push(
      "BEGIN:VEVENT",
      `UID:${o.slot.id}-${o.date}@spartacus`,
      `DTSTAMP:${now}`,
      `DTSTART:${icsTime(o.at)}`,
      `DTEND:${icsTime(end)}`,
      fold(`SUMMARY:${icsText(summary)}`),
      ...(details ? [fold(`DESCRIPTION:${icsText(details)}`)] : []),
      ...(links[0]?.link ? [fold(`URL:${links[0].link}`)] : []),
      "BEGIN:VALARM",
      "TRIGGER:-PT15M",
      "ACTION:DISPLAY",
      fold(`DESCRIPTION:${icsText(`${o.slot.streamer} goes live in 15 minutes`)}`),
      "END:VALARM",
      "END:VEVENT"
    );
  }
  lines.push("END:VCALENDAR");
  res.setHeader("Cache-Control", "public, max-age=900");
  res.type("text/calendar; charset=utf-8").send(lines.join("\r\n") + "\r\n");
});

// ---- The full calendar page ----
// This month (it switches at midnight in the server's time zone on the 1st),
// plus the days from the months around it that fill out its first and last week.
export function buildSchedulePage(guildId: string, s: LoadedSchedule, base: string, now = new Date()): string {
  const today = todayIn(s.tz, now);
  const first = `${today.slice(0, 8)}01`;
  const nextMonth = addDaysIso(first, 32).slice(0, 8) + "01";
  const last = addDaysIso(nextMonth, -1);
  const off = s.look.weekStart === "mon" ? 1 : 0;
  const wd = (d: string) => new Date(`${d}T12:00:00Z`).getUTCDay();
  const start = addDaysIso(first, -((wd(first) - off + 7) % 7));
  const end = addDaysIso(last, 6 - ((wd(last) - off + 7) % 7));
  const days = Math.round((Date.parse(`${end}T12:00:00Z`) - Date.parse(`${start}T12:00:00Z`)) / 86_400_000) + 1;
  const PALETTE = ["#FF7A1A", "#4DA3FF", "#36D399", "#E1306C", "#FFB547", "#B48CFF"];
  const names: string[] = [];
  const streams = scheduleOccurrences(s.slots, s.tz, start, days).map((o) => {
    if (!names.includes(o.slot.streamer)) names.push(o.slot.streamer);
    const endsAt = o.at.getTime() + o.slot.durationMin * 60_000;
    const links = cleanSlotPlatforms(o.slot.platforms).filter((p) => p.link);
    return {
      date: o.date,
      at: o.at.getTime(),
      end: endsAt,
      past: endsAt < now.getTime(),
      who: o.slot.streamer,
      color: (o.slot.streamerId && s.colors.get(o.slot.streamerId)) || PALETTE[names.indexOf(o.slot.streamer) % PALETTE.length],
      title: o.slot.streamTitle ?? "",
      game: o.slot.title ?? "",
      msg: o.slot.message ?? "",
      links: links.map((p) => ({ name: SCHEDULE_PLATFORM_NAMES[p.platform], url: p.link })),
    };
  });
  const t = CALENDAR_THEMES[s.theme] ?? CALENDAR_THEMES.steel;
  const data = JSON.stringify({
    name: s.look.webTitle || s.name,
    sub: s.look.webSub,
    btn: s.look.webBtn,
    showPast: s.look.webPast,
    chip: s.look.chip,
    weekStart: s.look.weekStart,
    first,
    start,
    days,
    today,
    streams,
    feed: scheduleFeedUrl(base, guildId),
    month: new Date(`${first}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "long", year: "numeric" }),
  }).replace(/</g, "\\u003c");
  const vars = `--bg:${t.bg};--bg2:${t.bg2};--panel:${t.panel};--line:${t.line};--fg:${t.fg};--muted:${t.muted};--acc:${s.look.accent || t.accent};--rad:${s.look.rounded ? "10px" : "3px"};color-scheme:${s.theme === "light" ? "light" : "dark"}`;
  return PAGE.replace("__VARS__", vars).replace("__DATA__", data);
}

router.get("/public/schedule/:guildId", async (req, res) => {
  const s = await loadSchedule(req.params.guildId);
  if (!s) return res.status(404).type("text/html").send("<!doctype html><meta charset=utf-8><title>Not found</title><p style='font-family:sans-serif'>This server's stream schedule isn't public.</p>");
  res.setHeader("Cache-Control", "public, max-age=120");
  res.type("text/html").send(buildSchedulePage(req.params.guildId, s, publicApiBase(req)));
});

const PAGE = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>Stream Calendar</title>
<style>
:root{__VARS__}
*{box-sizing:border-box}
body{margin:0;background:linear-gradient(160deg,var(--bg),var(--bg2) 60%) fixed;color:var(--fg);font:15px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif}
.wrap{max-width:820px;margin:0 auto;padding:20px max(14px,env(safe-area-inset-right)) 60px max(14px,env(safe-area-inset-left));display:grid;gap:14px}
h1{margin:0;font-size:24px}
.sub{color:var(--muted);font-size:13px}
.card{background:color-mix(in srgb,var(--panel) 85%,transparent);border:1px solid var(--line);border-radius:14px;padding:14px;display:grid;gap:10px}
.addbtn{all:unset;cursor:pointer;justify-self:start;display:flex;gap:10px;align-items:center;background:color-mix(in srgb,var(--acc) 22%,transparent);border:1px solid var(--acc);border-radius:12px;padding:10px 14px;font-weight:700}
.mh{display:flex;align-items:baseline;gap:10px}.mh h2{margin:0;font-size:20px;flex:1}
.grid{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:5px}
.dow{text-align:center;font-size:11px;font-weight:800;letter-spacing:.08em;color:var(--muted)}
.day{all:unset;cursor:pointer;box-sizing:border-box;min-height:72px;border:1px solid var(--line);border-radius:var(--rad);background:var(--panel);padding:5px;display:grid;align-content:start;gap:3px;min-width:0}
.day.other{opacity:.38}.day.today{outline:2px solid var(--acc);outline-offset:-1px}
.day b{font-size:12px;color:var(--muted)}
.mo{font-size:9px;font-weight:800;letter-spacing:.06em;text-transform:uppercase}
.chip{border-radius:5px;padding:1px 5px;font-size:11px;font-weight:700;color:#0b0d12;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.chip.done{filter:grayscale(.7);opacity:.7;text-decoration:line-through}
.scrim{position:fixed;inset:0;background:#05080fcc;backdrop-filter:blur(3px);display:grid;place-items:center;z-index:20;padding:16px}
.pop{background:var(--panel);border:1px solid var(--line);border-radius:16px;padding:16px;width:min(440px,100%);max-height:85vh;overflow:auto;display:grid;gap:10px;box-shadow:0 20px 60px #000a;animation:pop .16s ease-out}
.ph{display:flex;align-items:center;gap:10px}.ph b{flex:1;font-size:18px}
.x{all:unset;cursor:pointer;width:32px;height:32px;border-radius:9px;display:grid;place-items:center;color:var(--muted)}
.ev{border-left:4px solid;border-radius:8px;background:color-mix(in srgb,var(--bg2) 60%,transparent);padding:10px 12px;display:grid;gap:2px}
.ev .t{font-size:20px;font-weight:800}.ev.done{opacity:.7}
.past{background:#2c2208;border:1px solid #6a4d12;color:#fbc54a;border-radius:10px;padding:10px 12px;font-size:14px}
.opt{display:flex;gap:12px;align-items:center;padding:12px;border-radius:12px;background:color-mix(in srgb,var(--bg2) 60%,transparent);border:1px solid var(--line);color:var(--fg);text-decoration:none}
.opt b{display:block}
a{color:#4da3ff}
.copy{all:unset;cursor:pointer;color:#4da3ff;font-size:13px}
button:focus-visible,a:focus-visible{outline:2px solid var(--acc);outline-offset:2px}
@keyframes pop{from{transform:scale(.96);opacity:0}to{transform:none;opacity:1}}
@media (prefers-reduced-motion:reduce){.pop{animation:none}}
@media (max-width:520px){.day{min-height:54px}.chip span{display:none}}
</style></head><body><div class="wrap">
<header style="display:grid;gap:8px"><div><div class="sub" style="letter-spacing:.1em">STREAM CALENDAR</div><h1 id="name"></h1><div class="sub" id="sub"></div></div>
<button type="button" class="addbtn" id="addbtn"></button></header>
<section class="card"><div class="mh"><h2 id="month"></h2></div><div class="grid" id="grid"></div>
<p class="sub" id="foot"></p></section>
</div><div id="layer"></div>
<script>
const D=__DATA__;
const esc=s=>String(s).replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
const add=(d,n)=>{const x=new Date(d+"T12:00:00Z");x.setUTCDate(x.getUTCDate()+n);return x.toISOString().slice(0,10)};
const nice=(d,o)=>new Date(d+"T12:00:00Z").toLocaleDateString(undefined,Object.assign({timeZone:"UTC"},o));
const time=ms=>new Date(ms).toLocaleTimeString(undefined,{hour:"numeric",minute:"2-digit"});
const shortTime=ms=>time(ms).replace(":00","").replace(" ","");
const chipText=s=>D.chip==="time"?"":D.chip==="title"?(s.title||s.game||s.who):D.chip==="who"?s.who:(s.game||s.title||s.who);
const gcal=s=>{const f=d=>new Date(d).toISOString().replace(/[-:]/g,"").replace(/\\.\\d{3}/,"");return "https://calendar.google.com/calendar/render?"+new URLSearchParams({action:"TEMPLATE",text:"🔴 "+s.who+" live"+(s.title?": "+s.title:""),dates:f(s.at)+"/"+f(s.end),details:[s.game?"Playing "+s.game:"",s.links[0]?s.links[0].url:""].filter(Boolean).join("\\n")})};
let sel=null, adding=false;
document.getElementById("name").textContent=D.name;
document.getElementById("sub").textContent=D.sub;
document.getElementById("addbtn").textContent=D.btn;
document.getElementById("month").textContent=D.month;
document.getElementById("foot").textContent="Faded days fill out the first and last week."+(D.showPast?" Crossed-out streams already happened.":"");
const names=D.weekStart==="mon"?["Mon","Tue","Wed","Thu","Fri","Sat","Sun"]:["Sun","Mon","Tue","Wed","Thu","Fri","Sat"];
function grid(){
  let h=names.map(n=>'<span class="dow">'+n+'</span>').join("");
  for(let i=0;i<D.days;i++){const d=add(D.start,i),other=d.slice(0,7)!==D.first.slice(0,7);
    const ss=D.streams.filter(s=>s.date===d&&(D.showPast||!s.past));
    h+='<button type="button" class="day'+(other?" other":"")+(d===D.today?" today":"")+'" data-d="'+d+'" aria-label="'+esc(nice(d,{weekday:"long",month:"long",day:"numeric"}))+'"><b>'+(other&&Number(d.slice(8))===1||(other&&i===0)?'<span class="mo">'+nice(d,{month:"short"})+'</span> ':'')+Number(d.slice(8))+'</b>'+ss.slice(0,3).map(s=>'<span class="chip'+(s.past?" done":"")+'" style="background:'+s.color+'">'+shortTime(s.at)+(chipText(s)?'<span> '+esc(chipText(s))+'</span>':'')+'</span>').join("")+'</button>'}
  document.getElementById("grid").innerHTML=h;
}
function popup(){
  const L=document.getElementById("layer");
  if(adding){L.innerHTML='<div class="scrim" data-close><div class="pop" role="dialog" aria-modal="true" aria-label="Add to my calendar"><div class="ph"><b>'+esc(D.btn)+'</b><button type="button" class="x" data-close aria-label="Close">✕</button></div><div class="sub">Pick your calendar app. New and changed streams show up by themselves, with a reminder 15 minutes before each one.</div>'+
    '<a class="opt" target="_blank" rel="noopener" href="https://calendar.google.com/calendar/r?cid='+encodeURIComponent(D.feed.replace(/^https?:/,"webcal:"))+'"><span style="font-size:24px">🗓️</span><span><b>Google Calendar</b><span class="sub">Android, or anyone with Gmail</span></span></a>'+
    '<a class="opt" href="'+esc(D.feed.replace(/^https?:/,"webcal:"))+'"><span style="font-size:24px">🍎</span><span><b>Apple Calendar</b><span class="sub">iPhone, iPad and Mac</span></span></a>'+
    '<a class="opt" target="_blank" rel="noopener" href="https://outlook.live.com/calendar/0/addfromweb?url='+encodeURIComponent(D.feed)+'&name='+encodeURIComponent(D.name+" streams")+'"><span style="font-size:24px">📧</span><span><b>Outlook</b><span class="sub">Outlook and Hotmail</span></span></a>'+
    '<div class="sub">Or copy the calendar link: <button type="button" class="copy" id="copy">Copy link</button></div></div></div>';
    L.querySelector(".x").focus();return}
  if(!sel){L.innerHTML="";return}
  const ss=D.streams.filter(s=>s.date===sel), past=ss.length&&ss.every(s=>s.past);
  L.innerHTML='<div class="scrim" data-close><div class="pop" role="dialog" aria-modal="true" aria-label="Streams on this day"><div class="ph"><b>'+esc(nice(sel,{weekday:"long",month:"long",day:"numeric"}))+'</b><button type="button" class="x" data-close aria-label="Close">✕</button></div>'+
    (past?'<div class="past">⏮ <b>This already happened.</b> '+(ss.length>1?"These streams were":"This stream was")+' scheduled for '+esc(nice(sel,{weekday:"short",month:"short",day:"numeric"}))+' and '+(ss.length>1?"are":"is")+' over now. Check the days ahead for what\\'s coming up.</div>':'')+
    (ss.length?ss.map(s=>'<div class="ev'+(s.past?" done":"")+'" style="border-color:'+s.color+'"><span class="t">'+time(s.at)+'</span><span>'+esc(s.title||s.game||s.who)+'</span><span class="sub">'+[s.game&&s.game!==s.title?"🎮 "+esc(s.game):"",esc(s.who)].filter(Boolean).join(" · ")+'</span>'+(s.msg?'<span class="sub">💬 '+esc(s.msg)+'</span>':'')+(s.past?'<span class="sub">✓ Streamed</span>':(s.links.length?'<span>'+s.links.map(l=>'<a href="'+esc(l.url)+'" target="_blank" rel="noopener">'+esc(l.name)+' ↗</a>').join(" · ")+'</span>':'')+'<a href="'+gcal(s)+'" target="_blank" rel="noopener" style="font-size:13px">📅 Add this stream to my calendar</a>')+'</div>').join(""):'<p class="sub">'+(sel<D.today?"No stream that day.":"No stream planned for this day yet.")+'</p>')+'</div></div>';
  L.querySelector(".x").focus();
}
document.addEventListener("click",async e=>{
  const c=e.target.closest("[data-close]");
  if(c&&(e.target===c||c.classList.contains("x"))){sel=null;adding=false;popup();return}
  const d=e.target.closest("[data-d]");if(d){sel=d.dataset.d;adding=false;popup();return}
  if(e.target.closest("#addbtn")){adding=true;popup();return}
  if(e.target.id==="copy"){try{await navigator.clipboard.writeText(D.feed);e.target.textContent="Copied ✓"}catch{prompt("Copy this link",D.feed)}}
});
document.addEventListener("keydown",e=>{if(e.key==="Escape"&&(sel||adding)){sel=null;adding=false;popup()}});
grid();
if(location.hash==="#add"){adding=true;popup()}
</script></body></html>`;

export default router;
