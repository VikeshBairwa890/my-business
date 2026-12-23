import { quotationSchema } from '../../validation/quotations/QuotationValidation.mjs';
import { QuotationService } from '../../services/quotations/QuotationService.mjs';

export class QuotationController {
  static async getAll(req, res) {
    try {
      const list = await QuotationService.list(req.user.orgId);
      return res.json(list);
    } catch (err) {
      return res.status(err.status || 500).json({ error: err.message });
    }
  }

  static async create(req, res) {
    try {
      const validated = quotationSchema.parse(req.body);
      const created = await QuotationService.create(req.user.orgId, validated);
      return res.status(201).json(created);
    } catch (err) {
      if (err.name === 'ZodError') {
        return res.status(400).json({ error: err.issues?.[0]?.message || 'Validation error' });
      }
      return res.status(err.status || 500).json({ error: err.message });
    }
  }

  static async update(req, res) {
    try {
      const validated = quotationSchema.partial().parse(req.body);
      const updated = await QuotationService.update(req.user.orgId, req.params.id, validated);
      return res.json(updated);
    } catch (err) {
      if (err.name === 'ZodError') {
        return res.status(400).json({ error: err.issues?.[0]?.message || 'Validation error' });
      }
      return res.status(err.status || 500).json({ error: err.message });
    }
  }

  static async remove(req, res) {
    try {
      const result = await QuotationService.remove(req.user.orgId, req.params.id);
      return res.json(result);
    } catch (err) {
      return res.status(err.status || 500).json({ error: err.message });
    }
  }
}

export default QuotationController;
