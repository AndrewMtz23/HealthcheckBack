import type { Recipient, Content, BulkNotice } from '../../types/delivery';

abstract class NotificationInterface {
  async send(recipient: Recipient, content: Content): Promise<boolean> {
    throw new Error('El método send debe ser implementado por las clases hijas');
  }

  async sendBulk(notifications: BulkNotice[]): Promise<number[]> {
    throw new Error('El método sendBulk debe ser implementado por las clases hijas');
  }
}

export = NotificationInterface;
