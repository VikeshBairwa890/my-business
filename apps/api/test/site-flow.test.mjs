import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import prisma from '../src/prisma.mjs';
import { siteSchema } from '../src/validation/sites/SiteValidation.mjs';
import { SiteService } from '../src/services/sites/SiteService.mjs';

const origSiteDelegate = prisma.site;
let sites;

beforeEach(() => {
  sites = new Map();
  prisma.site = {
    async create({ data }) {
      const id = data.id || `site_${sites.size + 1}`;
      const row = { id, ...data, createdAt: new Date(), updatedAt: new Date() };
      sites.set(id, row);
      return { ...row };
    },
    async findFirst({ where }) {
      for (const row of sites.values()) {
        if (row.id === where.id && row.orgId === where.orgId) return { ...row };
      }
      return null;
    },
    async update({ where, data }) {
      const existing = sites.get(where.id);
      if (!existing) throw new Error('Not found');
      const next = { ...existing, ...data, updatedAt: new Date() };
      sites.set(where.id, next);
      return { ...next };
    },
  };
});

afterEach(() => {
  prisma.site = origSiteDelegate;
});

test('Site schema and service support geo coordinates and optional 0 quantity for Unit Rate billing', async () => {
  const parsed = siteSchema.parse({
    name: 'Malviya Nagar Painting',
    owner_name: 'Rajesh Sharma',
    phone: '9876543210',
    address: 'Malviya Nagar, Jaipur',
    geo_lat: 26.8543,
    geo_lng: 75.8180,
    work_type: 'LABOUR',
    pricing: 'UNIT',
    unit: 'sq ft',
    unit_rate: 15000,
    quantity: 0,
  });

  const created = await SiteService.create('org_1', parsed);
  assert.equal(created.geoLat, 26.8543);
  assert.equal(created.geoLng, 75.8180);
  assert.equal(created.quantity, 0);
  assert.equal(created.contractAmount, 0);

  // Enter final measurement at site completion / billing
  const updated = await SiteService.update('org_1', created.id, { quantity: 1200 }, created);
  assert.equal(updated.quantity, 1200);
  assert.equal(updated.contractAmount, 1200 * 15000);
});
