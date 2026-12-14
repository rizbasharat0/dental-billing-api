import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import { AuditLog } from './audit-log.entity';

export interface AuditEntry {
  practiceId: string;
  userId: string | null; // null for background jobs
  action: string;
  entityType: string;
  entityId: string;
  details?: Record<string, unknown>;
}

@Injectable()
export class AuditService {
  constructor(@InjectRepository(AuditLog) private readonly repo: Repository<AuditLog>) {}

  /**
   * Writes an audit row. Pass the EntityManager of the surrounding transaction
   * so the audit entry commits or rolls back together with the change it describes.
   */
  async record(manager: EntityManager, entry: AuditEntry): Promise<void> {
    await manager.save(manager.create(AuditLog, { ...entry, details: entry.details ?? {} }));
  }

  list(practiceId: string, limit: number, offset: number) {
    return this.repo.find({
      where: { practiceId },
      order: { createdAt: 'DESC', id: 'DESC' },
      take: limit,
      skip: offset,
    });
  }
}
