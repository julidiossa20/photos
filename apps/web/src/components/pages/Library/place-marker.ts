import type { PhotoPlace } from '@photos/shared';
import { android, api } from '../../../services/api';
import styles from './PlacesPage.module.css';

const countFormat = new Intl.NumberFormat('es');

export function placeMarker(group: PhotoPlace) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = styles.marker ?? '';
  button.dataset.area = group.area;
  button.dataset.cluster = String(group.count > 1);
  button.setAttribute(
    'aria-label',
    group.count === 1
      ? 'Abrir recuerdo en este punto'
      : `Grupo de ${countFormat.format(group.count)} recuerdos en esta zona. Ver galería`,
  );
  const thumbnail = document.createElement('span');
  thumbnail.className = styles.markerThumbnail ?? '';
  thumbnail.setAttribute('aria-hidden', 'true');
  thumbnail.textContent = '▧';
  if (group.coverId && !android) {
    const image = document.createElement('img');
    image.alt = '';
    image.loading = 'lazy';
    image.decoding = 'async';
    image.addEventListener('error', () => image.remove(), { once: true });
    image.src = api.mediaUrl(group.coverId, 'thumbnail');
    thumbnail.append(image);
  }
  button.append(thumbnail);
  if (group.count > 1) {
    const count = document.createElement('span');
    count.textContent = countFormat.format(group.count);
    count.setAttribute('aria-hidden', 'true');
    button.append(count);
  }
  return button;
}
