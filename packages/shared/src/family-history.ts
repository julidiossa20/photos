const historyLabels: Record<string, string> = {
  represented_document_change: 'Cambio en Documentos en representación',
  represented_home_change: 'Cambio en Home en representación',
  application_granted_photos: 'Acceso a Photos concedido',
  application_revoked_photos: 'Acceso a Photos retirado',
  application_granted_documents: 'Acceso a Documents concedido',
  application_revoked_documents: 'Acceso a Documents retirado',
  application_granted_home: 'Acceso a Home concedido',
  application_revoked_home: 'Acceso a Home retirado',
  representation_started: 'Inicio de representación',
  representation_ended: 'Fin de representación',
  approve: 'Cuenta aprobada',
  reject: 'Solicitud rechazada',
  suspend: 'Cuenta suspendida',
  reactivate: 'Cuenta reactivada',
  close_sessions: 'Sesiones cerradas',
  reset_password: 'Contraseña restablecida',
  role_changed: 'Rol familiar guardado',
  access_changed: 'Permisos actualizados',
  membership_revoked: 'Membresía revocada',
  member_invited: 'Invitación enviada',
  registration_opened: 'Registro abierto',
  registration_closed: 'Registro cerrado',
  contribution_approved: 'Aportación aprobada',
  contribution_rejected: 'Aportación rechazada',
};

export function historyLabel(action: string) {
  const represented =
    /^represented_write (\S+) \/api\/v1\/(?:family\/)?(media|albums)(.*)$/.exec(
      action,
    );
  if (!represented) return historyLabels[action] ?? 'Acción administrativa';

  const [, method, resource, path] = represented;
  if (resource === 'media') {
    if (path === '/upload') return 'Aportación enviada en representación';
    if (path?.endsWith('/request-removal'))
      return 'Eliminación solicitada en representación';
    if (method === 'PATCH') return 'Favorito actualizado en representación';
  } else {
    if (path === '/') return 'Álbum creado en representación';
    if (path === '/folders') return 'Carpeta creada en representación';
    if (path?.startsWith('/folders/'))
      return 'Carpeta editada en representación';
    if (path === '/organization/move')
      return 'Contenido movido en representación';
    if (path === '/organization/memberships' || path?.endsWith('/items'))
      return 'Contenido de álbum organizado en representación';
    if (method === 'PATCH') return 'Álbum editado en representación';
  }
  return 'Cambio realizado en representación';
}
