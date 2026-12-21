/**
 * Extra permissions that can be granted or removed per user on top of their role.
 * ADMIN always has all of them. The frontend keeps a copy of these defaults (shared/utils/permissions.ts).
 */
export const PERMISSION_KEYS = ['cancelSales', 'changePrices', 'sellOnCredit', 'viewCosts'] as const;
export type PermissionKey = (typeof PERMISSION_KEYS)[number];
export type PermissionSet = Record<PermissionKey, boolean>;
export type PermissionOverrides = Partial<Record<PermissionKey, boolean>>;

const NONE: PermissionSet = { cancelSales: false, changePrices: false, sellOnCredit: false, viewCosts: false };

/** Defaults keep what each role could already do before permissions existed. */
export const ROLE_PERMISSIONS: Record<string, PermissionSet> = {
  ADMIN: { cancelSales: true, changePrices: true, sellOnCredit: true, viewCosts: true },
  VENDEDOR: { ...NONE, sellOnCredit: true },
  CONTABILIDAD: { ...NONE, viewCosts: true },
  ALMACENERO: { ...NONE },
};
/** Roles whose permissions can be adjusted. The others are fixed profiles. */
export const CONFIGURABLE_ROLES = ['VENDEDOR'];

export function rolePermissions(role?: string): PermissionSet {
  return { ...(ROLE_PERMISSIONS[role || ''] || ROLE_PERMISSIONS.VENDEDOR) };
}

export function effectivePermissions(user?: { role?: string; permissions?: PermissionOverrides | null } | null): PermissionSet {
  const base = rolePermissions(user?.role);
  if (user?.role === 'ADMIN' || !CONFIGURABLE_ROLES.includes(user?.role || '')) return base;
  for (const key of PERMISSION_KEYS) {
    const value = user?.permissions?.[key];
    if (typeof value === 'boolean') base[key] = value;
  }
  return base;
}

export function hasPermission(user: { role?: string; permissions?: PermissionOverrides | null } | null | undefined, key: PermissionKey): boolean {
  return effectivePermissions(user)[key];
}

/** Keeps only overrides that differ from the role default, so "restablecer" is simply an empty object. */
export function normalizeOverrides(role: string, overrides: PermissionOverrides = {}): PermissionOverrides {
  const base = rolePermissions(role);
  const result: PermissionOverrides = {};
  if (!CONFIGURABLE_ROLES.includes(role)) return result;
  for (const key of PERMISSION_KEYS) {
    if (typeof overrides[key] === 'boolean' && overrides[key] !== base[key]) result[key] = overrides[key];
  }
  return result;
}
