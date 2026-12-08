import { Injectable, NotFoundException } from '@nestjs/common';
import { DatabaseService } from '../../database/database.service';

@Injectable()
export class NotificationsService {
  constructor(private readonly db: DatabaseService) {}

  list(organizationId: string, unreadOnly = false) {
    return this.db
      .collection('notifications')
      .filter((notification) => notification.organizationId === organizationId)
      .filter((notification) => (unreadOnly ? !notification.read : true))
      .sort(
        (a, b) =>
          new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
      );
  }

  unreadCount(organizationId: string) {
    return this.db
      .collection('notifications')
      .filter(
        (notification) =>
          notification.organizationId === organizationId && !notification.read,
      ).length;
  }

  markRead(organizationId: string, id: string) {
    const notification = this.db
      .collection('notifications')
      .find(
        (item) => item.id === id && item.organizationId === organizationId,
      );
    if (!notification) throw new NotFoundException('Notification not found');
    return this.db.update('notifications', id, { read: true });
  }

  markAllRead(organizationId: string) {
    let count = 0;
    for (const notification of this.db.collection('notifications')) {
      if (notification.organizationId === organizationId && !notification.read) {
        notification.read = true;
        count++;
      }
    }
    this.db.persist();
    return { updated: count };
  }
}
