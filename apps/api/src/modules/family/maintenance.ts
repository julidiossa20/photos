import type { DataSource } from 'typeorm';
import { z } from 'zod';

export async function maintenanceCatalog(
  db: Pick<DataSource, 'query'>,
  account: string,
) {
  const actor = z.uuid().parse(account);
  const [library]: { id: string }[] = await db.query(
    `SELECT membership.library_id AS id FROM family_members membership JOIN users account ON account.id = membership.user_id
      JOIN libraries library ON library.id = membership.library_id
      WHERE membership.user_id = $1 AND membership.accepted AND membership.role = 'administrator'
        AND account.state = 'active' AND NOT account.password_temporary AND library.personal_owner IS NULL
        AND EXISTS (SELECT 1 FROM sessions session WHERE session.user_id = account.id
          AND session.family_admin_mode AND session.revoked_at IS NULL AND session.expires_at > now())`,
    [actor],
  );
  if (!library)
    throw new Error('Abre una sesión activa en modo Administrador.');
  return library.id;
}
