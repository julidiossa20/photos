const paths = {
  menu: 'M4 6h16M4 12h16M4 18h16',
  home: 'm3 11 9-8 9 8M5 10v10h5v-6h4v6h5V10',
  person: 'M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM4 21a8 8 0 0 1 16 0',
  eye: 'M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6S2 12 2 12Zm13 0a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
  eyeOff:
    'm3 3 18 18M10.6 6.1 12 6c6.4 0 10 6 10 6a17 17 0 0 1-3.2 3.6M6.2 7.7A18 18 0 0 0 2 12s3.6 6 10 6c1.4 0 2.7-.3 3.8-.8M9.8 9.8a3.1 3.1 0 0 0 4.4 4.4',
  photos:
    'M4 20h16a1 1 0 0 0 1-1V5a1 1 0 0 0-1-1H4a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1Zm-.5-4 5-5 4 4 3-3 5.5 5.5M16 8h.01',
  albums: 'M4 7h6l2 2h8v11H4zM7 4h12',
  folder:
    'M3 7a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
  favorite:
    'M20.8 5.8a5 5 0 0 0-7.1 0L12 7.5l-1.7-1.7a5 5 0 0 0-7.1 7.1l1.7 1.7L12 21l7.1-6.4 1.7-1.7a5 5 0 0 0 0-7.1Z',
  archive: 'M4 7v13h16V7M3 4h18v3H3zM9 11h6',
  document: 'M5 3h9l5 5v13H5zM14 3v6h5M8 13h8m-8 4h6',
  trash: 'M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 4v5m4-5v5',
  upload: 'M12 16V4m-5 5 5-5 5 5M4 16v4h16v-4',
  download: 'M12 4v12m-5-5 5 5 5-5M4 17v3h16v-3',
  settings: 'M4 7h16M4 12h16M4 17h16m-11-7v4m6 1v4m2-14v4',
  search: 'M21 21l-4.5-4.5m2-5.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0Z',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  edit: 'M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4',
  copy: 'M8 8h12v12H8zM16 8V4H4v12h4',
  inbox: 'M3 13h5l2 3h4l2-3h5M5 5h14l2 8v6H3v-6z',
  list: 'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01',
  grid: 'M4 4h7v7H4zm9 0h7v7h-7zM4 13h7v7H4zm9 0h7v7h-7z',
  plus: 'M12 5v14M5 12h14',
  close: 'm6 6 12 12M18 6 6 18',
  back: 'm11 5-7 7 7 7M4 12h16',
  previous: 'm15 6-6 6 6 6',
  next: 'm9 6 6 6-6 6',
  info: 'M12 11v5m0-8h.01m9 4a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z',
  help: 'M9.5 9a2.5 2.5 0 1 1 4.1 1.9c-1.1.9-1.6 1.1-1.6 2.6m0 3h.01M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z',
  play: 'm8 5 12 7-12 7z',
  check: 'm5 12 4 4L19 6',
  monitor: 'M3 4h18v12H3zm9 12v4m-4 0h8',
  phone:
    'M8 3h8a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zm3 15h2',
  calendar: 'M4 6h16v14H4zm0 4h16M8 4v4m8-4v4m-7 6h.01m3 0h.01m3 0h.01',
  pin: 'M19 10c0 5-7 10-7 10s-7-5-7-10a7 7 0 1 1 14 0zm-5 0a2 2 0 1 1-4 0 2 2 0 0 1 4 0z',
  tag: 'M3 5h8l10 10-6 6L5 11H3zm4 3h.01',
  clock: 'M12 7v5l3 2m6-2a9 9 0 1 1-18 0 9 9 0 0 1 18 0z',
  expand: 'M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5',
  zoom: 'M21 21l-5-5m2-5a7 7 0 1 1-14 0 7 7 0 0 1 14 0Zm-7-3v6m-3-3h6',
  attach:
    'm21 11-8.5 8.5a5 5 0 0 1-7-7L14 4a3.5 3.5 0 0 1 5 5l-8.5 8.5a2 2 0 0 1-3-3L15 7',
  up: 'm6 15 6-6 6 6',
  down: 'm6 9 6 6 6-6',
};
export type IconName = keyof typeof paths;
export function Icon({ name }: { name: IconName }) {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[name]} />
    </svg>
  );
}
