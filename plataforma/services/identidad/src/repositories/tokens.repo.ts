// app_refresh_tokens (tabla de soporte, fuera del modelo evaluado). Solo se guarda el hash.
import type { DbPool, Queryable } from '@empresa/shared';

export interface RefreshTokenRow {
  jti: string;
  id_usuario: number;
  familia: string;
  expira: string;
  revocado: string | null;
  motivo_revocado: string | null;
}

export type MotivoRevocado = 'LOGOUT' | 'ROTADO' | 'REUSO' | 'ADMIN' | 'INACTIVO';

export class TokensRepository {
  constructor(private readonly pool: DbPool) {}

  async insert(
    t: {
      jti: string;
      id_usuario: number;
      familia: string;
      token_hash: string;
      expira: Date;
      ip?: string;
      user_agent?: string;
    },
    db: Queryable = this.pool,
  ): Promise<void> {
    await db.query(
      `INSERT INTO app_refresh_tokens (jti, id_usuario, familia, token_hash, expira, ip, user_agent)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        t.jti,
        t.id_usuario,
        t.familia,
        t.token_hash,
        t.expira.toISOString(),
        t.ip ?? null,
        t.user_agent?.slice(0, 255) ?? null,
      ],
    );
  }

  /** Bloquea la fila para la rotación (evita dos refrescos simultáneos con el mismo token). */
  async findByHashForUpdate(hash: string, db: Queryable): Promise<RefreshTokenRow | null> {
    const r = await db.query<RefreshTokenRow>(
      `SELECT jti, id_usuario, familia, expira, revocado, motivo_revocado
         FROM app_refresh_tokens WHERE token_hash = $1 FOR UPDATE`,
      [hash],
    );
    return r.rows[0] ?? null;
  }

  async revoke(jti: string, motivo: MotivoRevocado, db: Queryable, reemplazadoPor?: string): Promise<void> {
    await db.query(
      `UPDATE app_refresh_tokens SET revocado = now(), motivo_revocado = $2, reemplazado_por = $3
        WHERE jti = $1 AND revocado IS NULL`,
      [jti, motivo, reemplazadoPor ?? null],
    );
  }

  async revokeFamily(familia: string, motivo: MotivoRevocado, db: Queryable = this.pool): Promise<number> {
    const r = await db.query(
      `UPDATE app_refresh_tokens SET revocado = now(), motivo_revocado = $2 WHERE familia = $1 AND revocado IS NULL`,
      [familia, motivo],
    );
    return r.rowCount ?? 0;
  }

  async revokeAllForUser(
    idUsuario: number,
    motivo: MotivoRevocado,
    db: Queryable = this.pool,
    exceptFamilia?: string,
  ): Promise<number> {
    const r = await db.query(
      `UPDATE app_refresh_tokens SET revocado = now(), motivo_revocado = $2
        WHERE id_usuario = $1 AND revocado IS NULL AND ($3::uuid IS NULL OR familia <> $3::uuid)`,
      [idUsuario, motivo, exceptFamilia ?? null],
    );
    return r.rowCount ?? 0;
  }

  async revokeByHash(hash: string, motivo: MotivoRevocado): Promise<void> {
    await this.pool.query(
      `UPDATE app_refresh_tokens SET revocado = now(), motivo_revocado = $2 WHERE token_hash = $1 AND revocado IS NULL`,
      [hash, motivo],
    );
  }

  async familiaOf(hash: string): Promise<string | null> {
    const r = await this.pool.query<{ familia: string }>(
      `SELECT familia FROM app_refresh_tokens WHERE token_hash = $1`,
      [hash],
    );
    return r.rows[0]?.familia ?? null;
  }
}
