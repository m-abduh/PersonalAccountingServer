import { Module } from '@nestjs/common';
import { AiController } from './ai.controller.js';
import { AiService } from './ai.service.js';
import { DashboardModule } from '../dashboard/dashboard.module.js';

@Module({
  imports: [DashboardModule],
  controllers: [AiController],
  providers: [AiService],
})
export class AiModule {}
