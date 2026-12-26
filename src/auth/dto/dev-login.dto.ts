import { z } from 'zod';

export const devLoginSchema = z.object({
  email: z.string().email().optional(),
  name: z.string().min(1).optional(),
});

export type DevLoginDto = z.infer<typeof devLoginSchema>;
