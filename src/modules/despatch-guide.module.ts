import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { DespatchGuideDocument, DespatchGuideSchema } from '../infrastructure/database/mongodb/schemas/despatch-guide.schema';
import { DespatchGuideService } from '../application/services/despatch-guide.service';
import { CompanyModule } from './company.module';
import { DespatchGuideController } from '../presentation/controllers/despatch-guide.controller';

@Module({
  imports: [MongooseModule.forFeature([{ name: DespatchGuideDocument.name, schema: DespatchGuideSchema }]), CompanyModule],
  controllers: [DespatchGuideController],
  providers: [DespatchGuideService],
})
export class DespatchGuideModule {}
