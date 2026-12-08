import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { MaintenanceRecord, Vehicle } from '../../common/types';
import { newId, nowIso } from '../../common/utils';
import { DatabaseService } from '../../database/database.service';
import {
  CreateMaintenanceDto,
  UpdateMaintenanceDto,
} from './maintenance.dto';

@Injectable()
export class MaintenanceService {
  constructor(private readonly db: DatabaseService) {}

  private enrich(record: MaintenanceRecord) {
    const vehicle = this.db.findById<Vehicle>('vehicles', record.vehicleId);
    const isOverdue =
      record.status === 'overdue' ||
      (record.status === 'scheduled' &&
        new Date(record.scheduledDate).getTime() < Date.now());
    return {
      ...record,
      vehicleCode: vehicle?.code,
      vehicleName: vehicle ? `${vehicle.manufacturer} ${vehicle.model}` : undefined,
      plate: vehicle?.plate,
      isOverdue,
      daysUntilDue: Math.ceil(
        (new Date(record.scheduledDate).getTime() - Date.now()) /
          (1000 * 60 * 60 * 24),
      ),
    };
  }

  list(
    organizationId: string,
    query: { status?: string; vehicleId?: string; search?: string } = {},
  ) {
    const search = query.search?.toLowerCase().trim();
    return this.db
      .collection('maintenance')
      .filter((record) => record.organizationId === organizationId)
      .filter((record) => (query.status ? record.status === query.status : true))
      .filter((record) =>
        query.vehicleId ? record.vehicleId === query.vehicleId : true,
      )
      .map((record) => this.enrich(record))
      .filter((record) =>
        search
          ? `${record.vehicleCode} ${record.description} ${record.provider}`
              .toLowerCase()
              .includes(search)
          : true,
      )
      .sort(
        (a, b) =>
          new Date(a.scheduledDate).getTime() -
          new Date(b.scheduledDate).getTime(),
      );
  }

  summary(organizationId: string) {
    const records = this.db
      .collection('maintenance')
      .filter((record) => record.organizationId === organizationId);
    const now = Date.now();
    const upcoming = records
      .filter(
        (record) =>
          record.status === 'scheduled' &&
          new Date(record.scheduledDate).getTime() >= now &&
          new Date(record.scheduledDate).getTime() <= now + 30 * 86400_000,
      )
      .map((record) => this.enrich(record));
    const overdue = records
      .filter(
        (record) =>
          record.status === 'overdue' ||
          (record.status === 'scheduled' &&
            new Date(record.scheduledDate).getTime() < now),
      )
      .map((record) => this.enrich(record));
    const completed = records.filter((record) => record.status === 'completed');
    return {
      scheduled: records.filter((record) => record.status === 'scheduled').length,
      inProgress: records.filter((record) => record.status === 'in_progress').length,
      completed: completed.length,
      overdue: overdue.length,
      upcoming: upcoming.slice(0, 6),
      overdueRecords: overdue,
      upcomingCostAoa: upcoming.reduce((sum, record) => sum + record.costAoa, 0),
      totalCostAoa: records.reduce((sum, record) => sum + record.costAoa, 0),
      downtimeHours: records.reduce(
        (sum, record) => sum + record.downtimeHours,
        0,
      ),
      complianceNote:
        overdue.length > 0
          ? `${overdue.length} maintenance item(s) require attention.`
          : 'No overdue maintenance items.',
    };
  }

  create(organizationId: string, dto: CreateMaintenanceDto) {
    const vehicle = this.db.findById<Vehicle>('vehicles', dto.vehicleId);
    if (!vehicle || vehicle.organizationId !== organizationId) {
      throw new BadRequestException('Vehicle not found');
    }
    const record: MaintenanceRecord = {
      ...dto,
      id: newId('mnt'),
      organizationId,
      status: dto.status ?? 'scheduled',
      downtimeHours: dto.downtimeHours ?? 0,
    } as MaintenanceRecord;
    this.db.insert('maintenance', record);
    if (record.status === 'in_progress') {
      this.db.update('vehicles', vehicle.id, { status: 'maintenance' });
    }
    return this.enrich(record);
  }

  update(organizationId: string, id: string, dto: UpdateMaintenanceDto) {
    const record = this.db.findById<MaintenanceRecord>('maintenance', id);
    if (!record || record.organizationId !== organizationId) {
      throw new NotFoundException('Maintenance record not found');
    }
    const patch: Partial<MaintenanceRecord> = { ...dto };
    if (dto.status === 'completed' && !dto.completedDate) {
      patch.completedDate = nowIso();
    }
    if (dto.status === 'in_progress') {
      this.db.update('vehicles', record.vehicleId, { status: 'maintenance' });
    }
    if (dto.status === 'completed') {
      const otherOpen = this.db
        .collection('maintenance')
        .some(
          (item) =>
            item.vehicleId === record.vehicleId &&
            item.id !== id &&
            ['in_progress', 'overdue'].includes(item.status),
        );
      if (!otherOpen) {
        const vehicle = this.db.findById<Vehicle>('vehicles', record.vehicleId);
        if (vehicle && vehicle.status === 'maintenance') {
          this.db.update('vehicles', record.vehicleId, {
            status: 'active',
            updatedAt: nowIso(),
          });
        }
      }
    }
    const updated = this.db.update('maintenance', id, patch);
    return this.enrich(updated as MaintenanceRecord);
  }

  remove(organizationId: string, id: string) {
    const record = this.db.findById<MaintenanceRecord>('maintenance', id);
    if (!record || record.organizationId !== organizationId) {
      throw new NotFoundException('Maintenance record not found');
    }
    this.db.remove('maintenance', id);
    return { message: 'Maintenance record removed' };
  }
}
