import * as z from 'zod/v4';

export const storeSchema = z.enum(['apple', 'google']);

export const practiceSchema = z.object({
  dataTypeId: z.string(),
  collected: z.boolean(),
  shared: z.boolean(),
  linkedToUser: z.boolean(),
  usedForTracking: z.boolean(),
  optional: z.boolean(),
  ephemeral: z.boolean(),
  purposes: z.array(
    z.enum([
      'app_functionality',
      'analytics',
      'personalization',
      'third_party_advertising',
      'developer_advertising',
      'developer_communications',
      'fraud_security_compliance',
      'account_management',
      'other',
    ]),
  ),
});
