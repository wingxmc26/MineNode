export type Role = 'user' | 'support' | 'admin' | 'superadmin';

export const PERMISSIONS = [
  'users.view',
  'users.moderate',
  'users.plan',
  'roles.assign',
  'bots.monitor',
  'bots.stop',
  'features.manage',
  'plans.manage',
  'announcements.manage',
  'tickets.manage',
  'audit.view',
  'system.view',
  'config.manage',
] as const;
export type Permission = (typeof PERMISSIONS)[number];

const ROLE_PERMS: Record<Role, readonly Permission[]> = {
  user: [],
  support: ['users.view', 'tickets.manage', 'announcements.manage'],
  admin: PERMISSIONS.filter((p) => p !== 'roles.assign') as Permission[],
  superadmin: PERMISSIONS,
};

export const ROLE_RANK: Record<Role, number> = { user: 0, support: 1, admin: 2, superadmin: 3 };

export const permissionsFor = (role: Role): readonly Permission[] => ROLE_PERMS[role] ?? [];
export const hasPermission = (role: Role, p: Permission) => permissionsFor(role).includes(p);
export const isStaff = (role: Role) => permissionsFor(role).length > 0;
