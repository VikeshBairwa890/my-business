import prisma from '../../prisma.mjs';

export class SupplierService {
  static async list(orgId) {
    return await prisma.supplier.findMany({
      where: { orgId },
      orderBy: { name: 'asc' },
    });
  }

  static async getById(orgId, id) {
    const supplier = await prisma.supplier.findFirst({
      where: { orgId, id },
    });
    if (!supplier) {
      const err = new Error('Supplier not found');
      err.status = 404;
      throw err;
    }
    return supplier;
  }

  static async create(orgId, data, id = undefined) {
    const name = String(data.name || '').trim();
    if (!name) throw new Error('Supplier name is required');

    const openingBalance = Math.round(Number(data.openingBalance ?? data.opening_balance ?? 0) || 0);
    const commissionType = String(data.commissionType ?? data.commission_type ?? 'NONE').toUpperCase();
    const commissionValue = Number(data.commissionValue ?? data.commission_value ?? 0) || 0;
    const commissionDirection = String(
      data.commissionDirection ?? data.commission_direction ?? 'RECEIVE'
    ).toUpperCase();

    if (commissionType === 'PERCENT' && (commissionValue < 0 || commissionValue > 100)) {
      throw new Error('Commission percentage must be between 0 and 100');
    }

    return await prisma.supplier.create({
      data: {
        ...(id ? { id } : {}),
        orgId,
        name,
        phone: String(data.phone || '').trim(),
        category: String(data.category || 'MATERIAL').toUpperCase(),
        shopName: String(data.shopName ?? data.shop_name ?? '').trim(),
        openingBalance,
        commissionType: ['NONE', 'PERCENT', 'FIXED'].includes(commissionType) ? commissionType : 'NONE',
        commissionValue: commissionType === 'NONE' ? 0 : commissionValue,
        commissionDirection: commissionDirection === 'PAY' ? 'PAY' : 'RECEIVE',
        notes: String(data.notes || '').trim(),
        active: data.active !== undefined ? Boolean(data.active) : true,
      },
    });
  }

  static async update(orgId, id, data, existing = null) {
    if (!existing) {
      await this.getById(orgId, id);
    }

    const updateData = {};
    if (data.name !== undefined) {
      const name = String(data.name || '').trim();
      if (!name) throw new Error('Supplier name is required');
      updateData.name = name;
    }
    if (data.phone !== undefined) updateData.phone = String(data.phone || '').trim();
    if (data.category !== undefined) {
      updateData.category = String(data.category || 'MATERIAL').toUpperCase();
    }
    if (data.shopName !== undefined || data.shop_name !== undefined) {
      updateData.shopName = String(data.shopName ?? data.shop_name ?? '').trim();
    }
    if (data.openingBalance !== undefined || data.opening_balance !== undefined) {
      updateData.openingBalance = Math.round(
        Number(data.openingBalance ?? data.opening_balance ?? 0) || 0
      );
    }
    if (data.commissionType !== undefined || data.commission_type !== undefined) {
      const ct = String(data.commissionType ?? data.commission_type ?? 'NONE').toUpperCase();
      updateData.commissionType = ['NONE', 'PERCENT', 'FIXED'].includes(ct) ? ct : 'NONE';
      if (updateData.commissionType === 'NONE') updateData.commissionValue = 0;
    }
    if (data.commissionValue !== undefined || data.commission_value !== undefined) {
      const val = Number(data.commissionValue ?? data.commission_value ?? 0) || 0;
      const effType = updateData.commissionType || existing?.commissionType || 'NONE';
      if (effType === 'PERCENT' && (val < 0 || val > 100)) {
        throw new Error('Commission percentage must be between 0 and 100');
      }
      updateData.commissionValue = effType === 'NONE' ? 0 : val;
    }
    if (data.commissionDirection !== undefined || data.commission_direction !== undefined) {
      const dir = String(data.commissionDirection ?? data.commission_direction ?? 'RECEIVE').toUpperCase();
      updateData.commissionDirection = dir === 'PAY' ? 'PAY' : 'RECEIVE';
    }
    if (data.notes !== undefined) updateData.notes = String(data.notes || '').trim();
    if (data.active !== undefined) updateData.active = Boolean(data.active);

    return await prisma.supplier.update({
      where: { id },
      data: updateData,
    });
  }
}

export default SupplierService;
