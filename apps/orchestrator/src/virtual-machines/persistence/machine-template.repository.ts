import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { MachineTemplate } from './machine-template.entity';

@Injectable()
export class MachineTemplateRepository {
  constructor(
    @InjectRepository(MachineTemplate)
    private readonly rows: Repository<MachineTemplate>,
  ) {}

  list(): Promise<MachineTemplate[]> {
    return this.rows.find({ order: { name: 'ASC' } });
  }

  count(): Promise<number> {
    return this.rows.count();
  }

  find(id: string): Promise<MachineTemplate | null> {
    return this.rows.findOneBy({ id });
  }

  save(template: MachineTemplate): Promise<MachineTemplate> {
    return this.rows.save(this.rows.create(template));
  }

  async remove(id: string): Promise<boolean> {
    const result = await this.rows.delete({ id });
    return (result.affected ?? 0) > 0;
  }
}
