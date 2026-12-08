// Command locks (Custom Commands → All commands): who can use a command.
//  - Everyone (no lock)
//  - Only these roles: members with at least one of roleIds
//  - This role and higher: members whose top role is at or above minRoleId
// Admins and the server owner can always use everything.

export type CommandLockMode = "everyone" | "roles" | "higher";

export interface CommandLock {
  minRoleId: string | null;
  roleIds: string[];
}

export const COMMAND_LOCK_ROLES_MAX = 25;

export const lockMode = (l: CommandLock): CommandLockMode => (l.roleIds.length ? "roles" : l.minRoleId ? "higher" : "everyone");

export function cleanLockRoleIds(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return [...new Set(v.filter((x): x is string => typeof x === "string" && /^\d{15,25}$/.test(x)))].slice(0, COMMAND_LOCK_ROLES_MAX);
}

// The roles a role list or min role still points at (deleted roles don't lock anyone out).
export function lockAllows(
  lock: CommandLock,
  who: { boss: boolean; roleIds: string[]; topPosition: number },
  roles: Map<string, { position: number }>,
): boolean {
  if (who.boss) return true;
  const list = lock.roleIds.filter((id) => roles.has(id));
  if (list.length) return list.some((id) => who.roleIds.includes(id));
  const min = lock.minRoleId ? roles.get(lock.minRoleId) : undefined;
  if (min) return who.topPosition >= min.position;
  return true;
}
