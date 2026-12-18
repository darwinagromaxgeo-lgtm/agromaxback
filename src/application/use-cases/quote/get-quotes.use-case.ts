import { Injectable, Inject } from '@nestjs/common';
import { IQuoteRepository, QUOTE_REPOSITORY } from '../../../domain/repositories/quote.repository';
import { QuoteEntity, QuoteStatus } from '../../../domain/entities/quote.entity';
import { isQuoteExpired } from './quote-validity';

@Injectable()
export class GetQuotesUseCase {
  constructor(
    @Inject(QUOTE_REPOSITORY) private readonly quoteRepository: IQuoteRepository,
  ) {}

  private present(quote: QuoteEntity, now = new Date()): QuoteEntity {
    // Expiry is derived on the fly: a stored PENDING quote past its validity is shown as EXPIRED.
    return isQuoteExpired(quote, now) ? { ...quote, status: 'EXPIRED' as const } : quote;
  }

  async execute(params: { status?: QuoteStatus; clientId?: string; startDate?: Date; endDate?: Date; page?: number; limit?: number } = {}) {
    const expiry = params.status === 'EXPIRED' ? 'EXPIRED' as const : params.status === 'PENDING' ? 'ACTIVE' as const : undefined;
    const result = await this.quoteRepository.findAll(
      { status: expiry ? undefined : params.status, expiry, clientId: params.clientId, startDate: params.startDate, endDate: params.endDate },
      params.page ?? 1,
      params.limit ?? 20,
    );
    const now = new Date();
    result.data = result.data.map(quote => this.present(quote, now));
    return result;
  }

  async findById(id: string) {
    const quote = await this.quoteRepository.findById(id);
    return quote ? this.present(quote) : quote;
  }
}
