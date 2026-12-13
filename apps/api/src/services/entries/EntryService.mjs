import prisma from '../../prisma.mjs';

export class EntryService {
  static async listBySite(orgId, siteId) {
    return await prisma.entry.findMany({
      where: { orgId, siteId },
      include: { worker: true, supplier: true },
      orderBy: { date: 'desc' },
    });
  }

  static async create(orgId, data, id = undefined) {
    const siteId = data.siteId || data.site_id;
    const workerId = data.workerId || data.worker_id || null;
    const supplierId = data.supplierId || data.supplier_id || null;
    const linkedEntryId = data.linkedEntryId || data.linked_entry_id || null;
    const amount = Number(data.amount);
    const date = new Date(data.date);
    const dueDate = data.dueDate || data.due_date ? new Date(data.dueDate || data.due_date) : null;
    const quantity = data.quantity !== undefined && data.quantity !== null ? Number(data.quantity) : null;

    // Synchronous rule checks first (0ms)
    if (data.kind === 'WAGE_PAYMENT' && !workerId) {
      throw new Error('Select a worker for labour payments');
    }
    if (data.kind === 'SUPPLIER_PAYMENT' && !linkedEntryId && !supplierId) {
      throw new Error('Supplier payment must reference a cost bill or supplier');
    }
    if (data.kind === 'COMMISSION' && !supplierId) {
      throw new Error('Select a supplier or agent for commission entries');
    }

    const isLinkedBillPayment = data.kind === 'SUPPLIER_PAYMENT' && Boolean(linkedEntryId);

    // Run all verification queries in 1 parallel round-trip
    const [site, worker, supplier, bill, paidAggregate] = await Promise.all([
      prisma.site.findFirst({ where: { orgId, id: siteId } }),
      workerId ? prisma.worker.findFirst({ where: { orgId, id: workerId } }) : Promise.resolve(null),
      supplierId ? prisma.supplier.findFirst({ where: { orgId, id: supplierId } }) : Promise.resolve(null),
      isLinkedBillPayment
        ? prisma.entry.findFirst({ where: { orgId, id: linkedEntryId } })
        : Promise.resolve(null),
      isLinkedBillPayment
        ? prisma.entry.aggregate({
          where: { orgId, linkedEntryId, voidedAt: null },
          _sum: { amount: true },
        })
        : Promise.resolve(null),
    ]);

    if (!site) throw new Error('Site not found');
    if (workerId && !worker) throw new Error('Worker not found');
    if (supplierId && !supplier) throw new Error('Supplier not found');

    if (isLinkedBillPayment) {
      if (!bill || bill.voidedAt || !['MATERIAL', 'EXPENSE'].includes(bill.kind)) {
        throw new Error('Choose a valid cost bill from this site');
      }
      const alreadyPaid = Number(paidAggregate?._sum?.amount || 0);
      if (alreadyPaid + amount > Number(bill.amount)) {
        throw new Error('Payment exceeds bill balance');
      }
    }

    const commissionType = data.commissionType || data.commission_type || null;
    const commissionRateRaw = data.commissionRate ?? data.commission_rate;
    const commissionRate =
      commissionRateRaw !== undefined && commissionRateRaw !== null
        ? Number(commissionRateRaw)
        : null;
    const commissionDirection = data.commissionDirection || data.commission_direction || null;

    return await prisma.entry.create({
      data: {
        ...(id ? { id } : {}),
        orgId,
        siteId,
        workerId,
        supplierId,
        kind: data.kind,
        date,
        amount,
        description: data.description.trim(),
        party: data.party || '',
        mode: data.mode || 'CASH',
        reference: data.reference || '',
        dueDate,
        linkedEntryId,
        quantity,
        unit: data.unit || '',
        commissionType,
        commissionRate,
        commissionDirection,
      },
    });
  }

  static async getById(orgId, id) {
    return await prisma.entry.findFirst({ where: { orgId, id } });
  }

  static async update(orgId, id, data, existingEntry = null) {
    const existing = existingEntry || (await prisma.entry.findFirst({ where: { orgId, id } }));
    if (!existing) throw new Error('Entry not found');
    if (existing.voidedAt) throw new Error('Cannot edit a voided entry');

    const nextAmount =
      data.amount !== undefined ? Math.round(Number(data.amount)) : Number(existing.amount);
    if (!Number.isFinite(nextAmount) || nextAmount <= 0) {
      throw new Error('Enter a valid amount greater than 0');
    }

    const nextDate = data.date ? new Date(data.date) : existing.date;
    if (Number.isNaN(nextDate.getTime())) {
      throw new Error('Enter a valid date');
    }

    const nextDescription =
      data.description !== undefined ? String(data.description).trim() : existing.description;
    if (!nextDescription) {
      throw new Error('Description cannot be empty');
    }

    const requestedSiteId = data.siteId || data.site_id;
    const nextSiteId = requestedSiteId || existing.siteId;

    if (nextSiteId !== existing.siteId) {
      if (existing.kind === 'SUPPLIER_PAYMENT') {
        throw new Error('Cannot change site on a linked bill payment');
      }
      const site = await prisma.site.findFirst({ where: { orgId, id: nextSiteId } });
      if (!site) throw new Error('Site not found');
    }

    if (existing.kind === 'SUPPLIER_PAYMENT' && existing.linkedEntryId) {
      const [bill, otherPaidAgg] = await Promise.all([
        prisma.entry.findFirst({ where: { orgId, id: existing.linkedEntryId } }),
        prisma.entry.aggregate({
          where: {
            orgId,
            linkedEntryId: existing.linkedEntryId,
            voidedAt: null,
            id: { not: id },
          },
          _sum: { amount: true },
        }),
      ]);
      if (!bill || bill.voidedAt) {
        throw new Error('Linked bill not found or is voided');
      }
      const otherPaid = Number(otherPaidAgg?._sum?.amount || 0);
      if (otherPaid + nextAmount > Number(bill.amount)) {
        throw new Error('Payment exceeds bill balance');
      }
    }

    if (['MATERIAL', 'EXPENSE'].includes(existing.kind)) {
      const paidAgg = await prisma.entry.aggregate({
        where: { orgId, linkedEntryId: id, voidedAt: null },
        _sum: { amount: true },
      });
      const alreadyPaid = Number(paidAgg?._sum?.amount || 0);
      if (nextAmount < alreadyPaid) {
        throw new Error('Bill amount cannot be less than already paid amount');
      }
      if (alreadyPaid > 0 && nextSiteId !== existing.siteId) {
        throw new Error('Cannot change site for a bill with linked supplier payments');
      }
    }

    return await prisma.entry.update({
      where: { id },
      data: {
        siteId: nextSiteId,
        amount: nextAmount,
        date: nextDate,
        description: nextDescription,
        party: data.party !== undefined ? String(data.party).trim() : existing.party,
        mode: data.mode !== undefined ? String(data.mode).trim() || existing.mode : existing.mode,
        reference: data.reference !== undefined ? String(data.reference).trim() : existing.reference,
      },
    });
  }

  static async void(orgId, id, reason) {
    const [entry, linkedPayment] = await Promise.all([
      prisma.entry.findFirst({ where: { orgId, id } }),
      prisma.entry.findFirst({ where: { orgId, linkedEntryId: id, voidedAt: null } }),
    ]);
    if (!entry) throw new Error('Entry not found');
    if (entry.voidedAt) throw new Error('Entry is already voided');
    if (linkedPayment) {
      throw new Error('Void linked supplier payments before voiding this bill');
    }

    return await prisma.entry.update({
      where: { id },
      data: {
        voidedAt: new Date(),
        voidReason: reason || 'Voided by user',
      },
    });
  }
}

export default EntryService;
