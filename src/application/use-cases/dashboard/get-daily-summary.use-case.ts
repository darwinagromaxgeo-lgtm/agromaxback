import { Injectable, Inject } from '@nestjs/common';
import { ICashRegisterRepository, CASH_REGISTER_REPOSITORY } from '../../../domain/repositories/cash-register.repository';
import { summarizeCash } from '../../../shared/utils/cash-summary';
import { getTodayDateString } from '../../../shared/utils/date.util';

/**
 * Calendar period that contains `today` (YYYY-MM-DD, Lima).
 * daily = today; weekly = Monday of this week → today; monthly = 1st of this month → today.
 */
export function summaryPeriodRange(period: string, today: string): { startDate: string; endDate: string } {
  if (period === 'monthly') return { startDate: `${today.slice(0, 8)}01`, endDate: today };
  if (period === 'weekly') {
    const date = new Date(`${today}T12:00:00Z`);
    const daysSinceMonday = (date.getUTCDay() + 6) % 7;
    date.setUTCDate(date.getUTCDate() - daysSinceMonday);
    return { startDate: date.toISOString().slice(0, 10), endDate: today };
  }
  return { startDate: today, endDate: today };
}

@Injectable()
export class GetDailySummaryUseCase {
  constructor(
    @Inject(CASH_REGISTER_REPOSITORY) private readonly cashRegisterRepository: ICashRegisterRepository,
  ) {}

  async execute(period: string = 'daily', today: string = getTodayDateString()) {
    const { startDate, endDate } = summaryPeriodRange(period, today);
    const { data: registers } = await this.cashRegisterRepository.findAll({ startDate, endDate }, 1, 100);

    // Same rules as Caja: only the part of each expense paid from the register counts as a register expense.
    let income = 0, expense = 0, externalExpense = 0, contributions = 0;
    for (const register of registers) {
      const summary = summarizeCash(0, register.entries);
      income += Math.round(summary.income * 100);
      expense += Math.round(summary.expense * 100);
      externalExpense += Math.round(summary.externalExpense * 100);
      contributions += register.entries
        .filter(entry => !entry.isDeleted && entry.type === 'INCOME' && entry.category === 'CAPITAL_CONTRIBUTION')
        .reduce((sum, entry) => sum + Math.round(entry.amount * 100), 0);
    }

    const netCashFlow = (income - expense) / 100;
    return {
      period,
      startDate,
      endDate,
      totalIncome: income / 100,
      totalExpense: expense / 100,
      externalExpense: externalExpense / 100,
      capitalContributions: contributions / 100,
      netCashFlow,
      /** @deprecated Kept for older clients: this is the net cash flow, not a profit. */
      netProfit: netCashFlow,
      registersCount: registers.length,
    };
  }
}
