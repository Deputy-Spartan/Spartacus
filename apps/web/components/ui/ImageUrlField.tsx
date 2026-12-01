"use client";

import { useRef, useState } from "react";
import { api, type PictureLibrary } from "../../lib/api";

// "📤 Upload" for any picture link: pick a picture from the phone or computer,
// it's kept by the dashboard, and its link (which never expires) fills the box.
export function UploadPictureButton({ guildId, onUploaded, className = "" }: { guildId: string; onUploaded: (url: string) => void; className?: string }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleFile(file: File) {
    setError(null);
    if (file.size > 8 * 1024 * 1024) {
      setError("That picture is too big. The limit is 8 MB.");
      return;
    }
    setUploading(true);
    try {
      const { url } = await api.uploadImage(guildId, file);
      onUploaded(url);
    } catch (e) {
      setError(e instanceof Error ? e.message : "The upload didn't work. Try again.");
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => fileRef.current?.click()}
        disabled={uploading}
        className={`shrink-0 px-3 rounded-lg border border-white/10 bg-base-800 text-xs font-semibold text-slate-200 hover:border-neon-blue/40 hover:text-neon-blue disabled:opacity-50 whitespace-nowrap ${className}`}
      >
        {uploading ? "Uploading…" : "📤 Upload"}
      </button>
      <input
        ref={fileRef}
        type="file"
        accept="image/png,image/jpeg,image/gif,image/webp"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) handleFile(file);
        }}
      />
      {error && <p className="basis-full text-[11px] text-rose-400 mt-1">{error}</p>}
    </>
  );
}

// "🖼️ Pick": choose a picture Discord or the dashboard already has: the
// server's icon and banner, past uploads, pictures in saved embeds, and the
// server's emojis and stickers.
type LibTab = "server" | "uploads" | "used" | "emojis" | "stickers";
const LIB_TABS: Array<{ id: LibTab; name: string; empty: string }> = [
  { id: "server", name: "Server", empty: "This server has no icon or banner set." },
  { id: "uploads", name: "My uploads", empty: "Nothing uploaded yet. Use 📤 Upload to add one." },
  { id: "used", name: "In saved embeds", empty: "No saved embeds use a picture yet." },
  { id: "emojis", name: "Emojis", empty: "This server has no custom emojis." },
  { id: "stickers", name: "Stickers", empty: "This server has no stickers." },
];
export function PickPictureButton({ guildId, onPick, className = "" }: { guildId: string; onPick: (url: string) => void; className?: string }) {
  const [open, setOpen] = useState(false);
  const [lib, setLib] = useState<PictureLibrary | null>(null);
  const [failed, setFailed] = useState(false);
  const [tab, setTab] = useState<LibTab>("server");

  function show() {
    setOpen(true);
    if (!lib) {
      setFailed(false);
      api
        .getPictureLibrary(guildId)
        .then((l) => {
          setLib(l);
          // Start on the first tab that has something in it.
          setTab(LIB_TABS.find((t) => l[t.id].length)?.id ?? "server");
        })
        .catch(() => setFailed(true));
    }
  }
  const items = lib ? lib[tab] : [];

  return (
    <>
      <button
        type="button"
        onClick={show}
        className={`shrink-0 px-3 rounded-lg border border-white/10 bg-base-800 text-xs font-semibold text-slate-200 hover:border-neon-blue/40 hover:text-neon-blue whitespace-nowrap ${className}`}
      >
        🖼️ Pick
      </button>
      {open && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 p-0 sm:p-4" onClick={() => setOpen(false)}>
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Pick a picture"
            className="w-full sm:max-w-2xl max-h-[85vh] flex flex-col rounded-t-2xl sm:rounded-2xl border border-white/10 bg-base-900 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2 px-4 pt-4 pb-2">
              <b className="flex-1 text-base">Pick a picture</b>
              <button type="button" aria-label="Close" onClick={() => setOpen(false)} className="w-9 h-9 rounded-lg text-slate-400 hover:text-white">
                ✕
              </button>
            </div>
            <div className="flex gap-1 px-4 pb-2 overflow-x-auto">
              {LIB_TABS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  aria-pressed={tab === t.id}
                  onClick={() => setTab(t.id)}
                  className={`shrink-0 h-9 px-3 rounded-lg text-sm font-semibold ${tab === t.id ? "bg-neon-blue/15 text-neon-blue" : "text-slate-400 hover:text-slate-200"}`}
                >
                  {t.name}
                  {lib && <span className="ml-1 text-xs opacity-70">{lib[t.id].length}</span>}
                </button>
              ))}
            </div>
            <div className="overflow-y-auto px-4 pb-4">
              {failed ? (
                <p className="text-sm text-rose-300 py-6 text-center">Couldn&apos;t load pictures. Close this and try again.</p>
              ) : !lib ? (
                <p className="text-sm text-slate-500 py-6 text-center">Loading pictures…</p>
              ) : !items.length ? (
                <p className="text-sm text-slate-500 py-6 text-center">{LIB_TABS.find((t) => t.id === tab)!.empty}</p>
              ) : (
                <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
                  {items.map((p) => (
                    <button
                      key={p.url}
                      type="button"
                      title={p.name}
                      onClick={() => {
                        onPick(p.url);
                        setOpen(false);
                      }}
                      className="group rounded-xl border border-white/10 bg-base-950 p-2 grid gap-1.5 hover:border-neon-blue/60"
                    >
                      <span className="aspect-square w-full grid place-items-center overflow-hidden rounded-lg bg-[repeating-conic-gradient(#1f232c_0_25%,#181b22_0_50%)] bg-[length:16px_16px]">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={p.url} alt="" loading="lazy" className="max-w-full max-h-full object-contain" />
                      </span>
                      <span className="text-[11px] text-slate-400 truncate group-hover:text-slate-200">{p.name}</span>
                    </button>
                  ))}
                </div>
              )}
              {tab === "server" && lib && lib.server.length > 0 && (
                <p className="text-[11px] text-slate-500 mt-3">If you change the server icon or banner later, pick it again here so the embed shows the new one.</p>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}

interface ImageUrlFieldProps {
  guildId: string;
  value: string;
  onChange: (url: string) => void;
  placeholder?: string;
}

// A picture link box with the Upload button beside it.
export function ImageUrlField({ guildId, value, onChange, placeholder }: ImageUrlFieldProps) {
  return (
    <div className="flex flex-wrap gap-1.5">
      <input
        className="flex-1 min-w-0 bg-base-950 border border-white/10 rounded-lg p-2 text-xs"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
      />
      <PickPictureButton guildId={guildId} onPick={onChange} />
      <UploadPictureButton guildId={guildId} onUploaded={onChange} />
    </div>
  );
}
