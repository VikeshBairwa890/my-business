import { z } from 'zod';

const text = z.string().trim().min(1).max(200);
const short = z.string().trim().max(300).default('');
const signedMoney = z.number().min(-99999999999).max(99999999999);
const nonNeg = z.number().min(0).max(99999999999);

export const supplierSchema = z.object({
  name: text,
  phone: short.optional(),
  category: z.enum(['MATERIAL', 'AGENT', 'BOTH']).default('MATERIAL'),
  shopName: short.optional(),
  shop_name: short.optional(),
  openingBalance: signedMoney.optional(),
  opening_balance: signedMoney.optional(),
  commissionType: z.enum(['NONE', 'PERCENT', 'FIXED']).default('NONE'),
  commission_type: z.enum(['NONE', 'PERCENT', 'FIXED']).optional(),
  commissionValue: nonNeg.optional(),
  commission_value: nonNeg.optional(),
  commissionDirection: z.enum(['RECEIVE', 'PAY']).default('RECEIVE'),
  commission_direction: z.enum(['RECEIVE', 'PAY']).optional(),
  notes: z.string().trim().max(500).optional(),
  active: z.boolean().default(true),
});
