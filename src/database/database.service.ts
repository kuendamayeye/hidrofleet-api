import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { AuthUser, Database } from '../common/types';
import { newId, nowIso } from '../common/utils';
import { buildSeedDatabase } from './seed';

export type CollectionKey = Exclude<keyof Database, 'meta'>;

@Injectable()
export class DatabaseService implements OnModuleInit {
  private readonly logger = new Logger(DatabaseService.name);
  private readonly filePath: string;
  private readonly seedOnStart: boolean;
  private data!: Database;

  constructor(private readonly config: ConfigService) {
    const configured = this.config.get<string>('DATA_FILE') ?? './data/hydrofleet.json';
    this.filePath = resolve(process.cwd(), configured);
    this.seedOnStart =
      (this.config.get<string>('SEED_ON_START') ?? 'true') !== 'false';
  }

  onModuleInit(): void {
    this.load();
  }

  private load(): void {
    if (existsSync(this.filePath)) {
      try {
        const parsed = JSON.parse(readFileSync(this.filePath, 'utf8')) as Database;
        const loadedVersion = (parsed as any)?.meta?.version ?? 0;
        const seed = buildSeedDatabase();
        if (loadedVersion < (seed.meta.version ?? 0)) {
          // Prototype: auto-refresh demo data when schema/seed version changes.
          try { renameSync(this.filePath, `${this.filePath}.v${loadedVersion}-${Date.now()}.bak`); } catch { /* ignore */ }
          this.data = seed;
          this.persist();
          this.logger.log(`Seed version changed (v${loadedVersion} -> v${seed.meta.version}); reseeded local demo database at ${this.filePath}`);
          return;
        }
        this.data = this.reconcile(parsed);
        this.persist(); // persist reconciled shape
        this.logger.log(`Loaded local demo database from ${this.filePath}`);
        return;
      } catch (error) {
        this.logger.error(`Could not read ${this.filePath}: ${(error as Error).message}`);
        try {
          renameSync(this.filePath, `${this.filePath}.corrupt-${Date.now()}`);
        } catch {
          /* ignore */
        }
      }
    }
    if (!this.seedOnStart) {
      this.data = buildSeedDatabase();
      this.logger.warn('No database file found and seeding is disabled; using in-memory seed.');
      return;
    }
    this.data = buildSeedDatabase();
    this.persist();
    this.logger.log(`Seeded local demo database at ${this.filePath}`);
  }

  /** Adds any collection introduced after the file was first written. */
  private reconcile(loaded: Database): Database {
    const seed = buildSeedDatabase();
    const merged = { ...seed, ...loaded } as Database;
    for (const key of Object.keys(seed) as (keyof Database)[]) {
      if (merged[key] === undefined) {
        (merged as unknown as Record<string, unknown>)[key] = seed[key];
      }
    }
    merged.meta = { ...seed.meta, ...loaded.meta };
    return merged;
  }

  get db(): Database {
    return this.data;
  }

  collection<K extends CollectionKey>(key: K): Database[K] {
    return this.data[key];
  }

  find<T>(key: CollectionKey, predicate: (row: T) => boolean): T[] {
    return (this.data[key] as unknown as T[]).filter(predicate);
  }

  findOne<T>(key: CollectionKey, predicate: (row: T) => boolean): T | undefined {
    return (this.data[key] as unknown as T[]).find(predicate);
  }

  findById<T extends { id: string }>(key: CollectionKey, id: string): T | undefined {
    return (this.data[key] as unknown as T[]).find((row) => row.id === id);
  }

  insert<K extends CollectionKey>(key: K, row: Database[K][number]): Database[K][number] {
    (this.data[key] as unknown as unknown[]).push(row);
    this.persist();
    return row;
  }

  update<K extends CollectionKey>(
    key: K,
    id: string,
    patch: Partial<Database[K][number]>,
  ): Database[K][number] | undefined {
    const rows = this.data[key] as unknown as Array<{ id: string }>;
    const index = rows.findIndex((row) => row.id === id);
    if (index === -1) return undefined;
    rows[index] = { ...rows[index], ...patch };
    this.persist();
    return rows[index] as Database[K][number];
  }

  remove<K extends CollectionKey>(key: K, id: string): boolean {
    const rows = this.data[key] as unknown as Array<{ id: string }>;
    const index = rows.findIndex((row) => row.id === id);
    if (index === -1) return false;
    rows.splice(index, 1);
    this.persist();
    return true;
  }

  audit(user: AuthUser, action: string, entity: string, entityId: string): void {
    this.data.auditLogs.unshift({
      id: newId('aud'),
      organizationId: user.organizationId,
      userId: user.id,
      action,
      entity,
      entityId,
      at: nowIso(),
    });
    if (this.data.auditLogs.length > 500) this.data.auditLogs.length = 500;
    this.persist();
  }

  persist(): void {
    try {
      mkdirSync(dirname(this.filePath), { recursive: true });
      const temp = `${this.filePath}.tmp`;
      writeFileSync(temp, JSON.stringify(this.data, null, 2), 'utf8');
      renameSync(temp, this.filePath);
    } catch (error) {
      this.logger.error(`Failed to persist database: ${(error as Error).message}`);
    }
  }

  resetToSeed(): void {
    this.data = buildSeedDatabase();
    this.persist();
  }
}
