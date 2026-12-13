import { z } from 'zod';

const text = z.string().trim().min(1).max(200);
const short = z.string().trim().max(300).default('');
const amount = z.number().min(0).max(99999999999);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const siteSchema = z.object({
  name: text,
  ownerName: text.optional(),
  owner_name: text.optional(),
  phone: short,
  address: short,
  geoLat: z.number().min(-90).max(90).nullable().optional(),
  geo_lat: z.number().min(-90).max(90).nullable().optional(),
  geoLng: z.number().min(-180).max(180).nullable().optional(),
  geo_lng: z.number().min(-180).max(180).nullable().optional(),
  workType: z.enum(['LABOUR', 'MATERIAL']).optional(),
  work_type: z.enum(['LABOUR', 'MATERIAL']).optional(),
  pricing: z.enum(['FIXED', 'UNIT', 'DAILY']),
  contractAmount: amount.optional(),
  contract_amount: amount.optional(),
  quantity: z.number().min(0).max(10000000).default(0),
  unit: text.default('job'),
  unitRate: amount.optional(),
  unit_rate: amount.optional(),
  remainingEstimate: amount.optional(),
  remaining_estimate: amount.optional(),
  status: z.enum(['UPCOMING', 'ONGOING', 'PAUSED', 'COMPLETED']).default('ONGOING'),
  startDate: date.optional(),
  start_date: date.optional(),
  endDate: date.nullable().optional(),
  end_date: date.nullable().optional(),
  notes: z.string().max(4000).default(''),
});
