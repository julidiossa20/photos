import { z } from 'zod';

export const applicationIds = ['photos', 'documents', 'home'] as const;
export const applicationSchema = z.enum(applicationIds);
export type ApplicationId = z.infer<typeof applicationSchema>;
export const applicationDetails = {
  photos: {
    label: 'Photos',
    href: '/library',
    description: 'Fotografías, vídeos y recuerdos',
  },
  documents: {
    label: 'Documents',
    href: '/documents/',
    description: 'Documentos y archivos de la familia',
  },
  home: {
    label: 'Home',
    href: '/home/',
    description: 'Menús, compras y economía doméstica',
  },
} as const satisfies Record<
  ApplicationId,
  { label: string; href: string; description: string }
>;

export type ApplicationAccount = {
  id: string;
  name: string;
  email: string;
  applications: ApplicationId[];
};
