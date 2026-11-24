import { Prisma } from '@prisma/client';

export const D = (v: Prisma.Decimal.Value) => new Prisma.Decimal(v);
export const money = (v: Prisma.Decimal | null | undefined): string | null => (v == null ? null : v.toFixed(2));
// Admin-entered amount: up to 2 decimals, positive.
export const MONEY_INPUT = /^\d{1,10}(\.\d{1,2})?$/;
// Bid amount: exactly 2 decimals.
export const BID_INPUT = /^\d{1,10}\.\d{2}$/;
