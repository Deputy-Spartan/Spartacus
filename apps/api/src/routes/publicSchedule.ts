import { Router, type Request } from "express";
import { prisma } from "@spartacus/db";
import { SCHEDULE_PLATFORM_NAMES, addDaysIso, cleanSlotPlatforms, isValidTimezone, scheduleFeedUrl, scheduleOccurrences, todayIn } from "@spartacus/shared";
import { getBotClient } from "../lib/botClient";

// Stream Schedule, public (no login): the full calendar page that "Open full
// calendar" and "Add to my calendar" open, and the calendar feed phones
// subscribe to (Google, Apple, Outlook). Only for servers with the module on.
const router = Router();

function apiBase(req: Request): string {
  if (process.env.API_PUBLIC_URL) return process.env.API_PUBLIC_URL.replace(/\/+$/, "");
  // The same fallback as the bot's links: the Discord login callback's address.
  try {
    return new URL(process.env.DISCORD_REDIRECT_URI ?? "").origin;
  } catch {
    const proto = req.get("x-forwarded-proto")?.split(",")[0] || req.protocol;
    return `${proto}://${req.get("host")}`;
  }
}

async function loadSchedule(guildId: string) {
  if (!/^\d{15,25}$/.test(guildId)) return null;
  const on = await prisma.moduleToggle.findUnique({ where: { guildId_key: { guildId, key: "STREAM_SCHEDULE" } } });
  if (!on?.enabled) return null;
  const [config, slots, streamers, guild] = await Promise.all([
    prisma.streamExtrasConfig.findUnique({ where: { guildId } }),
    prisma.streamSlot.findMany({ where: { guildId } }),
    prisma.scheduleStreamer.findMany({ where: { guildId }, select: { id: true, color: true } }),
    prisma.guild.findUnique({ where: { id: guildId }, select: { name: true } }),
  ]);
  const tz = config && isValidTimezone(config.scheduleTimezone) ? config.scheduleTimezone : "UTC";
  const name = getBotClient()?.guilds.cache.get(guildId)?.name ?? guild?.name ?? "Stream";
  return { tz, slots, colors: new Map(streamers.map((s) => [s.id, s.color])), name };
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
router.get("/public/schedule/:guildId", async (req, res) => {
  const s = await loadSchedule(req.params.guildId);
  if (!s) return res.status(404).type("text/html").send("<!doctype html><meta charset=utf-8><title>Not found</title><p style='font-family:sans-serif'>This server's stream schedule isn't public.</p>");
  const today = todayIn(s.tz);
  const dow = (new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7;
  const start = addDaysIso(today, -dow);
  const PALETTE = ["#FF7A1A", "#4DA3FF", "#36D399", "#E1306C", "#FFB547", "#B48CFF"];
  const names: string[] = [];
  const streams = scheduleOccurrences(s.slots, s.tz, start, 42).map((o) => {
    if (!names.includes(o.slot.streamer)) names.push(o.slot.streamer);
    return {
      date: o.date,
      at: o.at.getTime(),
      dur: o.slot.durationMin,
      who: o.slot.streamer,
      color: (o.slot.streamerId && s.colors.get(o.slot.streamerId)) || PALETTE[names.indexOf(o.slot.streamer) % PALETTE.length],
      title: o.slot.streamTitle ?? "",
      game: o.slot.title ?? "",
      msg: o.slot.message ?? "",
      links: cleanSlotPlatforms(o.slot.platforms)
        .filter((p) => p.link)
        .map((p) => ({ name: SCHEDULE_PLATFORM_NAMES[p.platform], url: p.link })),
    };
  });
  const feed = scheduleFeedUrl(apiBase(req), req.params.guildId);
  const data = JSON.stringify({ name: s.name, start, today, streams, feed }).replace(/</g, "\\u003c");
  res.setHeader("Cache-Control", "public, max-age=120");
  res.type("text/html").send(PAGE.replace("__DATA__", data));
});

const PAGE = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>Stream Calendar</title>
<style>
:root{color-scheme:dark;--bg:#0f131b;--panel:#171d2a;--line:#2a3347;--fg:#eef2fb;--muted:#8f9bb6;--acc:#9fc1ff}
*{box-sizing:border-box}
body{margin:0;background:linear-gradient(160deg,#232a38,#0f131b 60%) fixed;color:var(--fg);font:15px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif}
.wrap{max-width:820px;margin:0 auto;padding:20px max(14px,env(safe-area-inset-right)) 60px max(14px,env(safe-area-inset-left));display:grid;gap:14px}
h1{margin:0;font-size:24px}
.sub{color:var(--muted);font-size:13px}
.card{background:#171d2acc;border:1px solid var(--line);border-radius:14px;padding:14px}
.nav{display:flex;gap:6px;flex-wrap:wrap}
.nav button{all:unset;cursor:pointer;padding:6px 12px;border-radius:999px;border:1px solid var(--line);font-size:13px;font-weight:600}
.nav button[aria-pressed=true]{background:#24406e;border-color:var(--acc)}
.grid{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:5px}
.dow{text-align:center;font-size:11px;font-weight:800;letter-spacing:.08em;color:var(--muted)}
.day{all:unset;cursor:pointer;box-sizing:border-box;min-height:72px;border:1px solid var(--line);border-radius:10px;background:var(--panel);padding:5px;display:grid;align-content:start;gap:3px;min-width:0}
.day.past{opacity:.4}.day.today{outline:2px solid var(--acc);outline-offset:-1px}.day.sel{background:#1f3156;border-color:var(--acc)}
.day b{font-size:12px;color:var(--muted)}
.chip{border-radius:5px;padding:1px 5px;font-size:11px;font-weight:700;color:#0b0d12;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ev{border-left:4px solid;border-radius:8px;background:var(--panel);padding:10px 12px;display:grid;gap:2px}
.ev .t{font-size:20px;font-weight:800}
a{color:#4da3ff}
.add{display:grid;gap:8px}
.opt{display:flex;gap:12px;align-items:center;padding:12px;border-radius:12px;background:var(--panel);border:1px solid var(--line);color:var(--fg);text-decoration:none}
.opt b{display:block}
.copy{all:unset;cursor:pointer;color:#4da3ff;font-size:13px}
button:focus-visible,a:focus-visible{outline:2px solid var(--acc);outline-offset:2px}
@media (max-width:520px){.day{min-height:54px}.chip span{display:none}}
</style></head><body><div class="wrap">
<header style="display:grid;gap:8px"><div><div class="sub">STREAM CALENDAR</div><h1 id="name"></h1><div class="sub">Times are in your own time zone · tap a day</div></div>
<a href="#add" class="opt" style="justify-self:start;background:#24406e;border-color:var(--acc);padding:10px 14px"><span style="font-size:20px">📅</span><b>Add to my calendar</b></a></header>
<section class="card"><div class="nav" id="weeks"></div></section>
<section class="card"><div class="grid" id="grid"></div></section>
<section class="card" id="detail"></section>
<section class="card add" id="add"><b style="font-size:17px">📅 Add these streams to your calendar</b>
<div class="sub">Pick your calendar app. New and changed streams show up by themselves, with a reminder 15 minutes before each one.</div>
<a class="opt" id="g" target="_blank" rel="noopener"><span style="font-size:24px">🗓️</span><span><b>Google Calendar</b><span class="sub">Android, or anyone with Gmail</span></span></a>
<a class="opt" id="a"><span style="font-size:24px">🍎</span><span><b>Apple Calendar</b><span class="sub">iPhone, iPad and Mac</span></span></a>
<a class="opt" id="o" target="_blank" rel="noopener"><span style="font-size:24px">📧</span><span><b>Outlook</b><span class="sub">Outlook and Hotmail</span></span></a>
<div class="sub">Or copy the calendar link: <button type="button" class="copy" id="copy">Copy link</button></div></section>
</div>
<script>
const D=__DATA__;
const esc=s=>String(s).replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
const add=(d,n)=>{const x=new Date(d+"T12:00:00Z");x.setUTCDate(x.getUTCDate()+n);return x.toISOString().slice(0,10)};
const nice=(d,o)=>new Date(d+"T12:00:00Z").toLocaleDateString(undefined,Object.assign({timeZone:"UTC"},o));
const time=ms=>new Date(ms).toLocaleTimeString(undefined,{hour:"numeric",minute:"2-digit"});
let week=0, sel=null;
document.getElementById("name").textContent=D.name;
function render(){
  document.getElementById("weeks").innerHTML=[0,1,2,3,4].map(w=>'<button type="button" data-w="'+w+'" aria-pressed="'+(week===w)+'">'+(w===0?"This week":w===1?"Next week":"Week of "+nice(add(D.start,w*7),{month:"short",day:"numeric"}))+'</button>').join("")+'<button type="button" data-w="all" aria-pressed="'+(week==="all")+'">Whole month</button>';
  const first=week==="all"?0:week*7, n=week==="all"?35:7;
  let h=["Mon","Tue","Wed","Thu","Fri","Sat","Sun"].map(d=>'<span class="dow">'+d+'</span>').join("");
  for(let i=first;i<first+n;i++){const d=add(D.start,i),ss=D.streams.filter(s=>s.date===d);
    h+='<button type="button" class="day'+(d<D.today?" past":"")+(d===D.today?" today":"")+(sel===d?" sel":"")+'" data-d="'+d+'"><b>'+(week==="all"?Number(d.slice(8)):nice(d,{weekday:"short"})+" "+Number(d.slice(8)))+'</b>'+ss.slice(0,3).map(s=>'<span class="chip" style="background:'+s.color+'">'+time(s.at)+'<span> '+esc(s.game||s.title||s.who)+'</span></span>').join("")+'</button>'}
  document.getElementById("grid").innerHTML=h;
  const det=document.getElementById("detail");
  if(!sel){det.innerHTML='<span class="sub">Tap a day to see its streams.</span>';return}
  const ss=D.streams.filter(s=>s.date===sel);
  det.innerHTML='<b style="font-size:18px">'+nice(sel,{weekday:"long",month:"long",day:"numeric"})+'</b>'+(ss.length?ss.map(s=>'<div class="ev" style="border-color:'+s.color+';margin-top:8px"><span class="t">'+time(s.at)+'</span><span>'+esc(s.title||s.game||s.who)+'</span><span class="sub">'+[s.game&&s.game!==s.title?"🎮 "+esc(s.game):"",esc(s.who)].filter(Boolean).join(" · ")+'</span>'+(s.msg?'<span class="sub">💬 '+esc(s.msg)+'</span>':'')+(s.links.length?'<span>'+s.links.map(l=>'<a href="'+esc(l.url)+'" target="_blank" rel="noopener">'+esc(l.name)+' ↗</a>').join(" · ")+'</span>':'')+'</div>').join(""):'<p class="sub">No stream this day.</p>');
}
document.addEventListener("click",e=>{const w=e.target.closest("[data-w]"),d=e.target.closest("[data-d]");
  if(w){week=w.dataset.w==="all"?"all":Number(w.dataset.w);render()}
  if(d){sel=d.dataset.d;render()}});
const webcal=D.feed.replace(/^https?:/,"webcal:");
document.getElementById("g").href="https://calendar.google.com/calendar/r?cid="+encodeURIComponent(webcal);
document.getElementById("a").href=webcal;
document.getElementById("o").href="https://outlook.live.com/calendar/0/addfromweb?url="+encodeURIComponent(D.feed)+"&name="+encodeURIComponent(D.name+" streams");
document.getElementById("copy").addEventListener("click",async()=>{try{await navigator.clipboard.writeText(D.feed);document.getElementById("copy").textContent="Copied ✓"}catch{prompt("Copy this link",D.feed)}});
const firstUp=D.streams.find(s=>s.date>=D.today);sel=firstUp?firstUp.date:D.today;
render();
if(location.hash==="#add")document.getElementById("add").scrollIntoView();
</script></body></html>`;

export default router;
