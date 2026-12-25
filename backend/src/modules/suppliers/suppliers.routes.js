import { z } from 'zod';
import { crud } from '../../utils/crud.js';
import { optional, required } from '../../utils/fields.js';

const schema = z.object({ name: required(150), document: optional(18), phone: optional(20), notes: optional(1000) });

export const suppliersRoutes = crud({
  table: 'suppliers', schema, nameColumn: 'name', searchColumns: ['name', 'document'],
  adminWrites: true, adminColumns: ['notes'],
});
