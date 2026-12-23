import { z } from 'zod';

const lineItemSchema = z.object({
  id: z.string().trim().min(1).max(120),
  description: z.string().trim().min(1).max(300),
  qty: z.string().trim().max(40).default(''),
  unit: z.string().trim().max(40).default('Sq Ft'),
  rate: z.string().trim().max(40).default(''),
  amount: z.string().trim().min(1).max(40),
  discountType: z.enum(['FIXED', 'PERCENT']).optional(),
  discountValue: z.string().trim().max(20).optional(),
});

export const quotationSchema = z.object({
  id: z.string().uuid().optional(),
  quoteNo: z.string().trim().min(1).max(40).optional(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  validUntil: z.string().trim().max(20).default(''),
  projectName: z.string().trim().min(1).max(200),
  clientName: z.string().trim().min(1).max(200),
  clientPhone: z.string().trim().max(40).default(''),
  address: z.string().trim().max(400).default(''),
  workType: z.enum(['LABOUR', 'MATERIAL']).default('MATERIAL'),
  discountType: z.enum(['FIXED', 'PERCENT']).default('FIXED'),
  discountValue: z.string().trim().max(20).default(''),
  gstPercent: z.string().trim().max(20).default(''),
  notes: z.string().max(4000).default(''),
  items: z.array(lineItemSchema).min(1),
  subtotal: z.number().min(0).max(99999999999).default(0),
  totalAmount: z.number().min(0).max(99999999999).default(0),
  status: z.enum(['DRAFT', 'SENT', 'PENDING', 'CANCELLED', 'CONVERTED']).default('DRAFT'),
  convertedSiteId: z.string().trim().max(120).nullable().optional(),
});
