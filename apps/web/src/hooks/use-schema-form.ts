import { zodResolver } from '@hookform/resolvers/zod';
import { useForm, type DefaultValues, type FieldValues } from 'react-hook-form';
import type { z } from 'zod';

export function useSchemaForm<T extends FieldValues>(schema: z.ZodType<T, T>, defaultValues?:DefaultValues<T>) {
  return useForm<T>({ resolver: zodResolver(schema), mode: 'onBlur', defaultValues });
}
