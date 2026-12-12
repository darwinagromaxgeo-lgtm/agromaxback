import { BadRequestException } from '@nestjs/common';
import { CashRegisterEntity } from '../../../domain/entities/cash-register.entity';
import { summarizeCash } from '../../../shared/utils/cash-summary';

export function resolveExpenseFunding(amount: number, amountFromRegister?: number, note?: string) {
  const fundingNote = note?.trim();
  if (amountFromRegister === undefined && fundingNote) {
    throw new BadRequestException('Indica cuánto del egreso sale de esta caja');
  }
  if (amountFromRegister !== undefined && amountFromRegister > amount) {
    throw new BadRequestException('El monto que sale de caja no puede superar el egreso');
  }
  const hasExternalFunds = amountFromRegister !== undefined && amountFromRegister < amount;
  if (hasExternalFunds && !fundingNote) {
    throw new BadRequestException('Indica de qué caja o fondo viene el dinero adicional');
  }
  return { amountFromRegister, fundingNote: hasExternalFunds ? fundingNote : undefined };
}

export function assertAvailableCash(register: CashRegisterEntity, additionalExpense: number) {
  const required = Math.round(additionalExpense * 100);
  if (required <= 0) return;
  const { expectedCash } = summarizeCash(register.openingBalance, register.entries);
  const available = Math.max(0, Math.round(expectedCash * 100));
  if (required > available) {
    throw new BadRequestException(`El efectivo disponible en esta caja es S/ ${(available / 100).toFixed(2)}. Indica cuánto sale de caja y de dónde viene el resto`);
  }
}
