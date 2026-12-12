import { PermissionFlagsBits, type ButtonInteraction, type ModalSubmitInteraction } from "discord.js";
import { canUpdatePost } from "@spartacus/shared";

// Who may use an ✏️ Update button: Manage Server always can, otherwise one of
// the roles picked on the dashboard.
export function mayUpdate(i: ButtonInteraction | ModalSubmitInteraction, editRoleIds: unknown): boolean {
  const m = i.member;
  const roles = !m ? [] : Array.isArray(m.roles) ? (m.roles as string[]) : [...m.roles.cache.keys()];
  const ids = Array.isArray(editRoleIds) ? editRoleIds.filter((x): x is string => typeof x === "string") : [];
  return canUpdatePost(roles, !!i.memberPermissions?.has(PermissionFlagsBits.ManageGuild), ids);
}

export const NOT_ALLOWED = "🔒 Only the roles staff picked on the dashboard can update this.";
