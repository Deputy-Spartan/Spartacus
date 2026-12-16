"use client";

import { useEffect, useState } from "react";
import type { ToolKey, ToolValue } from "@spartacus/shared";
import { api } from "./api";
import { useAutoSave, type AutoSaveStatus } from "./useAutoSave";

// Loads one of the "100 server tools" settings and saves it by itself.
export function useTool<K extends ToolKey>(guildId: string, key: K) {
  const [value, setValue] = useState<ToolValue<K> | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api
      .getToolSetting(guildId, key)
      .then(setValue)
      .catch((e) => setError((e as Error).message || "Couldn't load."));
  }, [guildId, key]);
  async function save() {
    if (value) await api.saveToolSetting(guildId, key, value);
  }
  const status = useAutoSave(value, save);
  const set = (patch: Partial<ToolValue<K>>) => setValue((v) => (v ? { ...v, ...patch } : v));
  return { value, set, status, save, error };
}

// One status for a page that saves several tools.
export function combinedStatus(list: AutoSaveStatus[]): AutoSaveStatus {
  for (const s of ["error", "saving", "pending", "saved"] as const) if (list.includes(s)) return s;
  return "idle";
}
