import { z } from 'zod';

export const familyRoles = ['administrator', 'collaborator', 'reader'] as const;
export const familyRoleSchema = z.enum(familyRoles);
export const familyInvitationSchema = z.strictObject({
  email: z.string().trim().toLowerCase().pipe(z.email().max(254)),
  role: familyRoleSchema,
});
export const familyMemberRoleSchema = z.strictObject({
  role: familyRoleSchema,
});
export const familyAccessSchema = z.strictObject({
  members: z
    .array(z.uuid())
    .max(100)
    .transform((ids) => [...new Set(ids)])
    .nullable(),
});
export const familyShareSchema = z.strictObject({
  ids: z
    .array(z.uuid())
    .min(1)
    .max(100)
    .transform((ids) => [...new Set(ids)]),
  confirm: z.literal(true),
});

export type FamilyRole = z.infer<typeof familyRoleSchema>;
export type FamilyStatus = { role: FamilyRole | null; invited: boolean };
export type FamilyMember = {
  id: string;
  name: string;
  email: string;
  role: FamilyRole;
  accepted: boolean;
};
