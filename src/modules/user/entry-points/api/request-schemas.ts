import { z } from 'zod';

export const editProfileBody = z
  .strictObject({
    displayName: z.string().trim().min(1).max(100).meta({ description: 'Shown as the author of forum posts and comments.' }),
  })
  .meta({ id: 'EditProfileRequest' });
