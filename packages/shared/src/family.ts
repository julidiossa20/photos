import { z } from 'zod';
import type { ApplicationId } from './ecosystem.js';

export const familyRoles = ['administrator', 'reader'] as const;
export const familyRoleSchema = z.enum(familyRoles);
export const familyMemberRoleSchema = z.strictObject({
  role: familyRoleSchema,
});
export type FamilyRole = z.infer<typeof familyRoleSchema>;
export type FamilyStatus = {
  role: FamilyRole;
  admin: boolean;
  epoch: string;
  contextId?: string;
  canSwitch?: boolean;
  applications?: ApplicationId[];
  represented?: {
    id: string;
    name: string;
    email: string;
    createdAt: string;
  } | null;
};
export type FamilyPermissionChange = {
  id: string;
  level: 'view' | 'organize' | null;
};
export type FamilyPermissionRow = FamilyPermissionChange & {
  name: string;
  application?: 'photos' | 'documents';
};
export type FamilyPermissionPage = {
  folders: FamilyPermissionRow[];
  visibleCount: number;
  nextOffset?: number | null;
  photos: { id: string; name: string }[];
};
