export type Row = { id: string;[key: string]: any };
export type Snapshot = {
  organization: {
    id?: string;
    name: string;
    phone?: string;
    gstin?: string;
    pan?: string;
    address?: string;
    city?: string;
    state?: string;
    pincode?: string;
    logo?: string;
    revision?: number;
  };
  user: { name: string; phone?: string; email?: string; avatar?: string; photo?: string;[key: string]: any };
  sites: Row[];
  workers: Row[];
  suppliers?: Row[];
  attendance: Row[];
  entries: Row[];
  khataParties?: Row[];
  khataEntries?: Row[];
  bankAccounts?: Row[];
  audit: any[];
};
export type Field = { key: string; label: string; placeholder?: string; numeric?: boolean; multiline?: boolean; options?: { label: string; value: string }[] };
export type FormSpec = { title: string; subtitle: string; action: string; entity_id?: string; fields: Field[]; initial: Record<string, string>; transform: (v: Record<string, string>) => Record<string, unknown> };
