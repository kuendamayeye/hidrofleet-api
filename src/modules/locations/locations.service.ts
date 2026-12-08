import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Location } from '../../common/types';
import { newId, nowIso } from '../../common/utils';
import { DatabaseService } from '../../database/database.service';
import { CreateLocationDto } from './locations.dto';

@Injectable()
export class LocationsService {
  constructor(private readonly db: DatabaseService) {}

  list(organizationId: string, query: { search?: string; type?: string } = {}) {
    const search = query.search?.toLowerCase().trim();
    return this.db
      .collection('locations')
      .filter(
        (location) =>
          location.organizationId === null ||
          location.organizationId === organizationId,
      )
      .filter((location) => (query.type ? location.type === query.type : true))
      .filter((location) =>
        search
          ? `${location.name} ${location.province}`
              .toLowerCase()
              .includes(search)
          : true,
      )
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  create(organizationId: string, dto: CreateLocationDto) {
    const location: Location = {
      id: newId('loc'),
      organizationId,
      name: dto.name.trim(),
      province: dto.province.trim(),
      type: dto.type,
      lat: dto.lat,
      lng: dto.lng,
      description: dto.description?.trim() ?? 'Custom company location.',
      isReference: false,
      createdAt: nowIso(),
    };
    this.db.insert('locations', location);
    return location;
  }

  update(organizationId: string, id: string, dto: CreateLocationDto) {
    const location = this.db.findById<Location>('locations', id);
    if (!location) throw new NotFoundException('Location not found');
    if (location.isReference || location.organizationId === null) {
      throw new BadRequestException('Reference locations cannot be edited');
    }
    if (location.organizationId !== organizationId) {
      throw new NotFoundException('Location not found');
    }
    return this.db.update('locations', id, dto);
  }

  remove(organizationId: string, id: string) {
    const location = this.db.findById<Location>('locations', id);
    if (!location) throw new NotFoundException('Location not found');
    if (location.isReference || location.organizationId === null) {
      throw new BadRequestException('Reference locations cannot be removed');
    }
    if (location.organizationId !== organizationId) {
      throw new NotFoundException('Location not found');
    }
    const usedByRoute = this.db
      .collection('routes')
      .some(
        (route) =>
          route.originId === id ||
          route.destinationId === id ||
          route.waypointIds.includes(id),
      );
    if (usedByRoute) {
      throw new BadRequestException(
        'Location is used by a saved route. Remove or edit the route first.',
      );
    }
    this.db.remove('locations', id);
    return { message: 'Location removed' };
  }
}
