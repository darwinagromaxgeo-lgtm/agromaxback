import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { ClientDocument, ClientSchema } from '../infrastructure/database/mongodb/schemas/client.schema';
import { SaleDocument, SaleSchema } from '../infrastructure/database/mongodb/schemas/sale.schema';
import { QuoteDocument, QuoteSchema } from '../infrastructure/database/mongodb/schemas/quote.schema';
import { CreditAccountDocument, CreditAccountSchema } from '../infrastructure/database/mongodb/schemas/credit-account.schema';
import { MongoClientRepository } from '../infrastructure/database/mongodb/repositories/mongo-client.repository';
import { CLIENT_REPOSITORY } from '../domain/repositories/client.repository';
import { CreateClientUseCase } from '../application/use-cases/client/create-client.use-case';
import { GetClientsUseCase } from '../application/use-cases/client/get-clients.use-case';
import { UpdateClientUseCase } from '../application/use-cases/client/update-client.use-case';
import { ClientRemovalUseCase } from '../application/use-cases/client/client-removal.use-case';
import { ClientController } from '../presentation/controllers/client.controller';

@Module({
  imports: [MongooseModule.forFeature([
    { name: ClientDocument.name, schema: ClientSchema },
    // Read-only here: to know whether a client still owes money or has history before removing it.
    { name: SaleDocument.name, schema: SaleSchema },
    { name: QuoteDocument.name, schema: QuoteSchema },
    { name: CreditAccountDocument.name, schema: CreditAccountSchema },
  ])],
  controllers: [ClientController],
  providers: [
    { provide: CLIENT_REPOSITORY, useClass: MongoClientRepository },
    CreateClientUseCase,
    GetClientsUseCase,
    UpdateClientUseCase,
    ClientRemovalUseCase,
  ],
  exports: [CLIENT_REPOSITORY],
})
export class ClientModule {}
