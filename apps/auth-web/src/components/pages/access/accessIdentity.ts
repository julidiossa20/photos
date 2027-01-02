import type { ApplicationId } from '@photos/shared';
import type { IconName } from '@photos/ui/Icon';

export type AccessIdentity = {
  id: ApplicationId | 'portal';
  name: string;
  title: string;
  description: string;
  icon: IconName;
  image: string;
  imagePosition: string;
};

const cover = (name: string) => `${import.meta.env.BASE_URL}covers/${name}.jpg`;

// Replace a cover by adding WebP/AVIF variants next to the JPEG (see CREDITS.md).
export const accessIdentities: Record<AccessIdentity['id'], AccessIdentity> = {
  portal: {
    id: 'portal',
    name: 'Mi espacio familiar',
    title: 'Todo lo de tu familia, con una sola cuenta',
    description: 'Fotos, documentos y el día a día de casa.',
    icon: 'home',
    image: cover('photos'),
    imagePosition: '76% center',
  },
  photos: {
    id: 'photos',
    name: 'Photos',
    title: 'Los recuerdos de tu familia',
    description: 'Fotos y vídeos familiares, guardados en casa.',
    icon: 'photos',
    image: cover('photos'),
    imagePosition: '76% center',
  },
  documents: {
    id: 'documents',
    name: 'Documents',
    title: 'Tus papeles, en orden y a mano',
    description: 'Documentos del hogar organizados y tranquilos.',
    icon: 'document',
    image: cover('documents'),
    imagePosition: 'center',
  },
  home: {
    id: 'home',
    name: 'Home',
    title: 'La vida en casa, organizada',
    description: 'Menús, compras y cuentas del hogar en familia.',
    icon: 'home',
    image: cover('home'),
    imagePosition: 'center',
  },
};
