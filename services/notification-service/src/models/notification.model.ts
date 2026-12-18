import { pool } from '../config/database';
import logger = require('../utils/logger');

type Channel = 'email' | 'sms';
interface NotificationInput {
  usuario_id: number;
  noticia_id?: number | null;
  titulo: string;
  mensaje: string;
  tipo: Channel;
}
type NewsNotification = NotificationInput & { noticia_id: number };
interface NotificationRow {
  id: number;
  titulo: string;
  mensaje: string;
  tipo: Channel;
  enviada: boolean | null;
  fecha_creacion: Date | null;
  fecha_envio: Date | null;
  noticia_id: number | null;
  noticia_titulo: string | null;
}
interface Contact {
  email: string;
  telefono: string | null;
  nombre: string;
}
interface PendingRow extends NotificationInput, Contact {
  id: number;
  tipo: 'email';
  noticia_id: number | null;
  noticia_titulo: string | null;
  tema_nombre: string | null;
}
interface UserPreferencesRow extends Contact {
  id: number;
  tipo_notificacion: Channel | null;
}
interface NotificationPage {
  data: NotificationRow[];
  pagination: { total: number; page: number; limit: number; total_pages: number };
}

function insertedId(row: { id: unknown } | undefined): number {
  if (typeof row?.id !== 'number' || !Number.isInteger(row.id)) {
    throw new TypeError('Invalid notification ID');
  }
  return row.id;
}

/**
 * Modelo para operaciones relacionadas con notificaciones
 */
class NotificationModel {
  /**
   * Crea una nueva notificación en la base de datos
   * @param {Object} notificationData - Datos de la notificación
   * @returns {Promise<Object>} - Notificación creada
   */
  async create(notificationData: NotificationInput): Promise<{ id: number }> {
    const { usuario_id, noticia_id, titulo, mensaje, tipo } = notificationData;

    try {
      const result = await pool.query<{ id: unknown }>(
        'INSERT INTO notificaciones (usuario_id, noticia_id, titulo, mensaje, tipo, enviada, fecha_creacion) VALUES ($1, $2, $3, $4, $5, FALSE, NOW()) RETURNING id',
        [usuario_id, noticia_id || null, titulo, mensaje, tipo]
      );

      return { id: insertedId(result.rows[0]) };
    } catch (error) {
      logger.error('Error al crear notificación:', error);
      throw error;
    }
  }

  /**
   * Actualiza el estado de una notificación a enviada
   * @param {number} id - ID de la notificación
   * @returns {Promise<boolean>} - Éxito de la operación
   */
  async markAsSent(id: number): Promise<boolean> {
    try {
      await pool.query(
        'UPDATE notificaciones SET enviada = TRUE, fecha_envio = NOW() WHERE id = $1',
        [id]
      );
      return true;
    } catch (error) {
      logger.error(`Error al marcar notificación ${id} como enviada:`, error);
      return false;
    }
  }

  /**
   * Actualiza el estado de múltiples notificaciones a enviadas
   * @param {Array} ids - Lista de IDs de notificaciones
   * @returns {Promise<boolean>} - Éxito de la operación
   */
  async markMultipleAsSent(ids: number[]): Promise<boolean> {
    if (!ids.length) return true;

    try {
      await pool.query(
        'UPDATE notificaciones SET enviada = TRUE, fecha_envio = NOW() WHERE id = ANY($1)',
        [ids]
      );
      return true;
    } catch (error) {
      logger.error(`Error al marcar múltiples notificaciones como enviadas:`, error);
      return false;
    }
  }

  /**
   * Obtiene notificaciones de un usuario
   * @param {Object} params - Parámetros de búsqueda
   * @returns {Promise<Object>} - Resultado paginado
   */
  async getByUser(params: { userId: number; limit?: number; page?: number }): Promise<NotificationPage> {
    const { userId, limit = 10, page = 1 } = params;
    const offset = (page - 1) * limit;

    try {
      const [notificationsResult, countResult] = await Promise.all([
        pool.query<NotificationRow>(
          `SELECT n.id, n.titulo, n.mensaje, n.tipo, n.enviada, n.fecha_creacion, n.fecha_envio,
                  n.noticia_id, no.titulo as noticia_titulo
           FROM notificaciones n
           LEFT JOIN noticias no ON n.noticia_id = no.id
           WHERE n.usuario_id = $1
           ORDER BY n.fecha_creacion DESC LIMIT $2 OFFSET $3`,
          [userId, limit, offset]
        ),
        pool.query<{ count: unknown }>('SELECT COUNT(*) FROM notificaciones WHERE usuario_id = $1', [userId])
      ]);

      const count = countResult.rows[0]?.count;
      if (typeof count !== 'string' || !/^\d+$/.test(count)) {
        throw new TypeError('Invalid notification count');
      }
      const total = parseInt(count);

      return {
        data: notificationsResult.rows,
        pagination: {
          total,
          page: parseInt(String(page)),
          limit: parseInt(String(limit)),
          total_pages: Math.ceil(total / limit)
        }
      };
    } catch (error) {
      logger.error('Error al obtener notificaciones del usuario:', error);
      throw error;
    }
  }

  /**
   * Obtiene notificaciones pendientes de envío
   * @returns {Promise<Array>} - Lista de notificaciones
   */
  async getPending(): Promise<PendingRow[]> {
    try {
      const result = await pool.query<PendingRow>(
        `SELECT n.id, n.usuario_id, n.titulo, n.mensaje, n.tipo, n.noticia_id, 
                u.email, u.telefono, u.nombre,
                no.titulo as noticia_titulo, t.nombre as tema_nombre
         FROM notificaciones n
         JOIN usuarios u ON n.usuario_id = u.id
         LEFT JOIN noticias no ON n.noticia_id = no.id
         LEFT JOIN temas t ON no.tema_id = t.id
         WHERE n.enviada = FALSE AND n.tipo = 'email' AND u.activo = TRUE
           AND EXISTS (SELECT 1 FROM preferencias_usuario pu WHERE pu.usuario_id = u.id
             AND pu.recibir_notificaciones = TRUE AND pu.tipo_notificacion = 'email')
         ORDER BY u.id, n.tipo, n.fecha_creacion ASC`
      );

      return result.rows;
    } catch (error) {
      logger.error('Error al obtener notificaciones pendientes:', error);
      throw error;
    }
  }

  /**
   * Elimina una notificación específica
   * @param {number} notificationId - ID de la notificación a eliminar
   * @returns {Promise<boolean>} - True si se eliminó correctamente
   */
  async delete(notificationId: number): Promise<boolean> {
    try {
      const result = await pool.query<{ id: number }>(
        'DELETE FROM notificaciones WHERE id = $1 RETURNING id',
        [notificationId]
      );

      return result.rows.length > 0;
    } catch (error) {
      logger.error(`Error al eliminar notificación ${notificationId}:`, error);
      throw error;
    }
  }

  /**
   * Verifica si una noticia ya generó notificación para un usuario
   * @param {number} userId - ID del usuario
   * @param {number} noticiaId - ID de la noticia
   * @returns {Promise<boolean>} - True si ya existe notificación
   */
  async existsForNewsAndUser(userId: number, noticiaId: number): Promise<boolean> {
    try {
      const result = await pool.query<{ id: number }>(
        `SELECT id FROM notificaciones 
         WHERE usuario_id = $1 AND noticia_id = $2`,
        [userId, noticiaId]
      );

      return result.rows.length > 0;
    } catch (error) {
      logger.error('Error al verificar existencia de notificación:', error);
      return false;
    }
  }

  /**
   * Crea múltiples notificaciones para noticias falsas
   * @param {Array} notifications - Datos de notificaciones a crear
   * @returns {Promise<Array>} - IDs de notificaciones creadas
   */
  async createBulkForFalseNews(notifications: NewsNotification[]): Promise<Array<NewsNotification & { id: number }>> {
    const client = await pool.connect();
    const createdIds: Array<NewsNotification & { id: number }> = [];

    try {
      await client.query('BEGIN');

      for (const notification of notifications) {
        const { usuario_id, noticia_id, titulo, mensaje, tipo } = notification;

        // Verificar si ya existe notificación para esta noticia y usuario
        const exists = await this.existsForNewsAndUser(usuario_id, noticia_id);
        if (exists) continue;

        // Crear la notificación
        const result = await client.query<{ id: unknown }>(
          `INSERT INTO notificaciones
           (usuario_id, noticia_id, titulo, mensaje, tipo, enviada, fecha_creacion)
           VALUES ($1, $2, $3, $4, $5, FALSE, NOW())
           RETURNING id`,
          [usuario_id, noticia_id, titulo, mensaje, tipo]
        );

        createdIds.push({
          id: insertedId(result.rows[0]),
          ...notification
        });
      }

      await client.query('COMMIT');
      return createdIds;
    } catch (error) {
      await client.query('ROLLBACK');
      logger.error('Error al crear notificaciones en masa:', error);
      return [];
    } finally {
      client.release();
    }
  }

  /**
  * Obtiene un usuario con sus preferencias de notificación
  * @param {number} userId - ID del usuario
  * @returns {Promise<Object>} - Usuario con preferencias
  */
  async getUserWithPreferences(userId: number): Promise<UserPreferencesRow | null> {
    try {
      const result = await pool.query<UserPreferencesRow>(
        `SELECT u.id, u.email, u.telefono, u.nombre, pu.tipo_notificacion
         FROM usuarios u
         LEFT JOIN preferencias_usuario pu ON u.id = pu.usuario_id
         WHERE u.id = $1`,
        [userId]
      );

      return result.rows[0] || null;
    } catch (error) {
      logger.error(`Error al obtener usuario ${userId} con preferencias:`, error);
      return null;
    }
  }
}

export = new NotificationModel();
