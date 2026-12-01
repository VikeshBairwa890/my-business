import prisma from '../../prisma.mjs';

const VALID_ACCOUNT_TYPES = new Set(['Current', 'Savings', 'Cash Credit (CC)']);

function normalizeAccountType(raw) {
  const clean = String(raw || 'Current').trim();
  return VALID_ACCOUNT_TYPES.has(clean) ? clean : 'Current';
}

export class BankService {
  static async getById(orgId, bankId) {
    return await prisma.bankAccount.findFirst({
      where: { orgId, id: bankId },
    });
  }

  static async create(orgId, data, id = undefined) {
    const bankName = String(data.bankName ?? data.bank_name ?? '').trim();
    const accountHolder = String(data.accountHolder ?? data.account_holder ?? '').trim();
    const accountNumber = String(data.accountNumber ?? data.account_number ?? '').trim();
    const ifscCode = String(data.ifscCode ?? data.ifsc_code ?? '').trim().toUpperCase();
    const upiId = String(data.upiId ?? data.upi_id ?? '').trim();
    const accountType = normalizeAccountType(data.accountType ?? data.account_type);

    if (!bankName) {
      const err = new Error('Bank name is required');
      err.status = 400;
      throw err;
    }
    if (!accountNumber) {
      const err = new Error('Account number is required');
      err.status = 400;
      throw err;
    }
    if (!ifscCode) {
      const err = new Error('IFSC code is required');
      err.status = 400;
      throw err;
    }

    return await prisma.$transaction(async (tx) => {
      const existingCount = await tx.bankAccount.count({ where: { orgId } });
      const shouldBePrimary = Boolean(data.isPrimary ?? data.is_primary) || existingCount === 0;

      if (shouldBePrimary && existingCount > 0) {
        await tx.bankAccount.updateMany({
          where: { orgId, isPrimary: true },
          data: { isPrimary: false },
        });
      }

      return await tx.bankAccount.create({
        data: {
          ...(id ? { id } : {}),
          orgId,
          bankName,
          accountHolder,
          accountNumber,
          ifscCode,
          accountType,
          upiId,
          isPrimary: shouldBePrimary,
        },
      });
    });
  }

  static async update(orgId, bankId, data, existing = null) {
    const current = existing || (await BankService.getById(orgId, bankId));
    if (!current) {
      const err = new Error('Bank account not found');
      err.status = 404;
      throw err;
    }

    const updateData = {};
    if (data.bankName !== undefined || data.bank_name !== undefined) {
      const val = String(data.bankName ?? data.bank_name ?? '').trim();
      if (!val) {
        const err = new Error('Bank name is required');
        err.status = 400;
        throw err;
      }
      updateData.bankName = val;
    }
    if (data.accountHolder !== undefined || data.account_holder !== undefined) {
      updateData.accountHolder = String(data.accountHolder ?? data.account_holder ?? '').trim();
    }
    if (data.accountNumber !== undefined || data.account_number !== undefined) {
      const val = String(data.accountNumber ?? data.account_number ?? '').trim();
      if (!val) {
        const err = new Error('Account number is required');
        err.status = 400;
        throw err;
      }
      updateData.accountNumber = val;
    }
    if (data.ifscCode !== undefined || data.ifsc_code !== undefined) {
      const val = String(data.ifscCode ?? data.ifsc_code ?? '').trim().toUpperCase();
      if (!val) {
        const err = new Error('IFSC code is required');
        err.status = 400;
        throw err;
      }
      updateData.ifscCode = val;
    }
    if (data.accountType !== undefined || data.account_type !== undefined) {
      updateData.accountType = normalizeAccountType(data.accountType ?? data.account_type);
    }
    if (data.upiId !== undefined || data.upi_id !== undefined) {
      updateData.upiId = String(data.upiId ?? data.upi_id ?? '').trim();
    }

    const nextPrimary = data.isPrimary !== undefined
      ? Boolean(data.isPrimary)
      : data.is_primary !== undefined
        ? Boolean(data.is_primary)
        : undefined;

    return await prisma.$transaction(async (tx) => {
      if (nextPrimary === true) {
        await tx.bankAccount.updateMany({
          where: { orgId, id: { not: bankId }, isPrimary: true },
          data: { isPrimary: false },
        });
        updateData.isPrimary = true;
      } else if (nextPrimary === false) {
        updateData.isPrimary = false;
      }

      return await tx.bankAccount.update({
        where: { id: bankId },
        data: updateData,
      });
    });
  }

  static async setPrimary(orgId, bankId) {
    const current = await BankService.getById(orgId, bankId);
    if (!current) {
      const err = new Error('Bank account not found');
      err.status = 404;
      throw err;
    }

    return await prisma.$transaction(async (tx) => {
      await tx.bankAccount.updateMany({
        where: { orgId, id: { not: bankId }, isPrimary: true },
        data: { isPrimary: false },
      });
      return await tx.bankAccount.update({
        where: { id: bankId },
        data: { isPrimary: true },
      });
    });
  }

  static async remove(orgId, bankId) {
    const current = await BankService.getById(orgId, bankId);
    if (!current) {
      const err = new Error('Bank account not found');
      err.status = 404;
      throw err;
    }

    await prisma.$transaction(async (tx) => {
      await tx.bankAccount.delete({ where: { id: bankId } });
      if (current.isPrimary) {
        const nextAcc = await tx.bankAccount.findFirst({
          where: { orgId },
          orderBy: { createdAt: 'asc' },
        });
        if (nextAcc) {
          await tx.bankAccount.update({
            where: { id: nextAcc.id },
            data: { isPrimary: true },
          });
        }
      }
    });

    return { id: bankId, deleted: true };
  }
}

export default BankService;
