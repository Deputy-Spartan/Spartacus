"use client";

import { useRef, useState } from "react";
import { api } from "../../lib/api";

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
      <UploadPictureButton guildId={guildId} onUploaded={onChange} />
    </div>
  );
}
