import { Injectable, NotFoundException } from '@nestjs/common';
import { Organization } from '../../common/types';
import { DatabaseService } from '../../database/database.service';
import { UpdateOrganizationDto } from './organizations.dto';

@Injectable()
export class OrganizationsService {
  constructor(private readonly db: DatabaseService) {}

  current(organizationId: string) {
    const organization = this.db
      .collection('organizations')
      .find((org) => org.id === organizationId);
    if (!organization) throw new NotFoundException('Organization not found');
    const vehicles = this.db
      .collection('vehicles')
      .filter((v) => v.organizationId === organizationId && v.status !== 'archived');
    const trips = this.db
      .collection('trips')
      .filter((t) => t.organizationId === organizationId);
    return {
      organization,
      stats: {
        vehicles: vehicles.length,
        drivers: this.db
          .collection('drivers')
          .filter((d) => d.organizationId === organizationId).length,
        users: this.db
          .collection('users')
          .filter((u) => u.organizationId === organizationId && u.active).length,
        trips: trips.length,
        stations: this.db
          .collection('stations')
          .filter((s) => s.organizationId === organizationId).length,
      },
    };
  }

  update(organizationId: string, dto: UpdateOrganizationDto) {
    // `@IsOptional()` lets null through, so drop nullish fields to avoid
    // wiping existing organisation details with an empty value.
    const patch = Object.fromEntries(
      Object.entries(dto).filter(([, value]) => value !== null && value !== undefined),
    ) as Partial<Organization>;
    const updated = this.db.update('organizations', organizationId, patch);
    if (!updated) throw new NotFoundException('Organization not found');
    return updated;
  }
}
