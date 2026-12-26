import { Module } from '@nestjs/common';
import { CoaController } from './coa.controller.js';
import { CoaService } from './coa.service.js';

@Module({
  controllers: [CoaController],
  providers: [CoaService],
  exports: [CoaService],
})
export class CoaModule {}
