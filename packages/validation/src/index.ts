// Use only for fields whose entire domain is a fixed list (never free text).
export function isAllowed<T extends string>(
  value: unknown,
  choices: readonly T[],
): value is T {
  return typeof value === 'string' && choices.some(choice => choice === value);
}

// A missing field and a malformed request must remain distinct.
export function optionalSingleField(
  params: URLSearchParams,
  field: string,
): string | undefined | null {
  if (params.size === 0) return undefined;
  if (params.size !== 1) return null;
  return params.get(field);
}
