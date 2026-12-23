import prisma from '../../prisma.mjs';

function toPaise(rupees) {
  return Math.round((Number(rupees) || 0) * 100);
}

function computeTotalsFromPayload(items = [], discountType = 'FIXED', discountValue = '', gstPercent = '') {
  const sub = (Array.isArray(items) ? items : []).reduce(
    (sum, it) => sum + (Number(it?.amount || 0) || 0),
    0
  );
  const rawDisc = Number(discountValue || 0) || 0;
  const disc =
    rawDisc > 0
      ? Math.min(
        sub,
        discountType === 'PERCENT'
          ? Math.round(((sub * rawDisc) / 100) * 100) / 100
          : Math.round(rawDisc * 100) / 100
      )
      : 0;
  const taxable = Math.max(0, sub - disc);
  const gstPct = Number(gstPercent || 0) || 0;
  const gst = gstPct > 0 ? Math.round(((taxable * gstPct) / 100) * 100) / 100 : 0;
  return { subtotal: sub, totalAmount: taxable + gst };
}

function serializeQuotation(row) {
  const items = Array.isArray(row.itemsJson) ? row.itemsJson : [];
  let subtotal = Number(row.subtotalPaise || 0) / 100;
  let totalAmount = Number(row.totalPaise || 0) / 100;
  if ((subtotal <= 0 || totalAmount <= 0) && items.length > 0) {
    const computed = computeTotalsFromPayload(
      items,
      row.discountType === 'PERCENT' ? 'PERCENT' : 'FIXED',
      row.discountValue || '',
      row.gstPercent || ''
    );
    if (subtotal <= 0) subtotal = computed.subtotal;
    if (totalAmount <= 0) totalAmount = computed.totalAmount;
  }
  return {
    id: row.id,
    quoteNo: row.quoteNo,
    date: row.date instanceof Date ? row.date.toISOString().slice(0, 10) : String(row.date).slice(0, 10),
    validUntil: row.validUntil || '',
    projectName: row.projectName,
    clientName: row.clientName,
    clientPhone: row.clientPhone || '',
    address: row.address || '',
    workType: row.workType === 'LABOUR' ? 'LABOUR' : 'MATERIAL',
    discountType: row.discountType === 'PERCENT' ? 'PERCENT' : 'FIXED',
    discountValue: row.discountValue || '',
    gstPercent: row.gstPercent || '',
    notes: row.notes || '',
    items,
    subtotal,
    totalAmount,
    status: row.status || 'DRAFT',
    convertedSiteId: row.convertedSiteId || null,
    createdAt: row.createdAt instanceof Date ? row.createdAt.toISOString() : String(row.createdAt),
  };
}

export class QuotationService {
  static async list(orgId) {
    const rows = await prisma.quotation.findMany({
      where: { orgId },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map(serializeQuotation);
  }

  static async getById(orgId, id) {
    const row = await prisma.quotation.findFirst({
      where: { orgId, id },
    });
    if (!row) {
      const err = new Error('Quotation not found');
      err.status = 404;
      throw err;
    }
    return row;
  }

  static async create(orgId, data) {
    let quoteNo = data.quoteNo;
    if (!quoteNo) {
      const [org, existingRows] = await Promise.all([
        prisma.organization.findUnique({
          where: { id: orgId },
          select: { lastQuoteSeq: true },
        }),
        prisma.quotation.findMany({
          where: { orgId },
          select: { quoteNo: true },
        }),
      ]);
      let maxNum = Number(org?.lastQuoteSeq || 0);
      for (const r of existingRows) {
        const n = parseInt(String(r.quoteNo || '').replace(/\D/g, ''), 10);
        if (Number.isFinite(n) && n > maxNum) maxNum = n;
      }
      const nextSeq = maxNum + 1;
      await prisma.organization.update({
        where: { id: orgId },
        data: { lastQuoteSeq: nextSeq },
      });
      quoteNo = `QT-${String(nextSeq).padStart(3, '0')}`;
    }

    const computed = computeTotalsFromPayload(
      data.items,
      data.discountType,
      data.discountValue,
      data.gstPercent
    );
    const finalSubtotal = Number(data.subtotal) > 0 ? Number(data.subtotal) : computed.subtotal;
    const finalTotal = Number(data.totalAmount) > 0 ? Number(data.totalAmount) : computed.totalAmount;

    const created = await prisma.quotation.create({
      data: {
        ...(data.id ? { id: data.id } : {}),
        orgId,
        quoteNo,
        date: new Date(data.date),
        validUntil: data.validUntil || '',
        projectName: data.projectName.trim(),
        clientName: data.clientName.trim(),
        clientPhone: data.clientPhone || '',
        address: data.address || '',
        workType: data.workType || 'MATERIAL',
        discountType: data.discountType === 'PERCENT' ? 'PERCENT' : 'FIXED',
        discountValue: data.discountValue || '',
        gstPercent: data.gstPercent || '',
        notes: data.notes || '',
        itemsJson: data.items || [],
        subtotalPaise: toPaise(finalSubtotal),
        totalPaise: toPaise(finalTotal),
        status: data.status || 'DRAFT',
        convertedSiteId: data.convertedSiteId || null,
      },
    });
    return serializeQuotation(created);
  }

  static async update(orgId, id, data) {
    await this.getById(orgId, id);

    const updateData = {};
    if (data.quoteNo !== undefined) updateData.quoteNo = data.quoteNo;
    if (data.date !== undefined) updateData.date = new Date(data.date);
    if (data.validUntil !== undefined) updateData.validUntil = data.validUntil;
    if (data.projectName !== undefined) updateData.projectName = data.projectName.trim();
    if (data.clientName !== undefined) updateData.clientName = data.clientName.trim();
    if (data.clientPhone !== undefined) updateData.clientPhone = data.clientPhone;
    if (data.address !== undefined) updateData.address = data.address;
    if (data.workType !== undefined) updateData.workType = data.workType;
    if (data.discountType !== undefined) updateData.discountType = data.discountType;
    if (data.discountValue !== undefined) updateData.discountValue = data.discountValue;
    if (data.gstPercent !== undefined) updateData.gstPercent = data.gstPercent;
    if (data.notes !== undefined) updateData.notes = data.notes;
    if (data.items !== undefined) updateData.itemsJson = data.items;
    if (data.subtotal !== undefined) updateData.subtotalPaise = toPaise(data.subtotal);
    if (data.totalAmount !== undefined) updateData.totalPaise = toPaise(data.totalAmount);
    if (data.status !== undefined) updateData.status = data.status;
    if (data.convertedSiteId !== undefined) updateData.convertedSiteId = data.convertedSiteId;

    const updated = await prisma.quotation.update({
      where: { id },
      data: updateData,
    });
    return serializeQuotation(updated);
  }

  static async remove(orgId, id) {
    const existing = await this.getById(orgId, id);
    if (existing.status === 'CONVERTED') {
      const err = new Error('Converted quotation cannot be deleted');
      err.status = 400;
      throw err;
    }
    await prisma.quotation.delete({ where: { id } });
    return { deleted: true, id };
  }
}
