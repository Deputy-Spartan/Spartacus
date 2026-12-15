"use client";

import { useEffect, useRef, useState } from "react";

export type AutoSaveStatus = "idle" | "pending" | "saving" | "saved" | "error";

// Saves a settings page by itself a moment after the last change. The first
// value that arrives is treated as "what is already saved"; after that, any
// change starts a countdown that restarts on every edit, then calls `save`.
// Navigating away with an unsaved change saves it on the way out.
// `resetKey` starts a fresh baseline when the thing being edited changes
// (for example switching to a different saved embed).
//
// Changes made while a save is still going (a slow or waking server can take
// seconds) are never lost: once it finishes, anything newer than what was
// sent is saved again. Some pages put the server's copy back into their state
// after saving; that echo arrives just after the save and isn't an edit.
export function useAutoSave<T>(value: T | null, save: () => Promise<unknown>, delay = 1500, resetKey?: string): AutoSaveStatus {
  const [status, setStatus] = useState<AutoSaveStatus>("idle");
  const [again, setAgain] = useState(0);
  const snapshot = useRef<string | null>(null); // what the server has
  const latest = useRef<string | null>(null); // what's on screen
  const saving = useRef(false);
  const skipNext = useRef(false);
  const dirty = useRef(false);
  const saveRef = useRef(save);
  saveRef.current = save;

  useEffect(() => {
    snapshot.current = null;
    dirty.current = false;
  }, [resetKey]);

  useEffect(() => {
    if (value === null) return;
    const json = JSON.stringify(value);
    latest.current = json;
    if (snapshot.current === null) {
      snapshot.current = json; // the loaded value
      return;
    }
    if (saving.current) {
      // An edit while the last save is still going: saved once that finishes.
      dirty.current = true;
      return;
    }
    if (skipNext.current) {
      // The server's copy, put back by the page right after saving.
      snapshot.current = json;
      skipNext.current = false;
      return;
    }
    if (json === snapshot.current) return;

    dirty.current = true;
    setStatus("pending");
    const timer = setTimeout(async () => {
      snapshot.current = json;
      saving.current = true;
      setStatus("saving");
      try {
        await saveRef.current();
        dirty.current = latest.current !== json;
        setStatus("saved");
      } catch {
        setStatus("error");
      }
      saving.current = false;
      skipNext.current = true;
      setTimeout(() => {
        skipNext.current = false;
        // Changed since what was sent (and not replaced by the server's copy): save that too.
        if (latest.current !== null && latest.current !== snapshot.current) setAgain((n) => n + 1);
      }, 400);
    }, delay);
    return () => clearTimeout(timer);
  }, [value, delay, again]);

  useEffect(
    () => () => {
      if (dirty.current) void saveRef.current().catch(() => null);
    },
    []
  );

  return status;
}
