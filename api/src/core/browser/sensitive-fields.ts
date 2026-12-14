/** Refuse typing into password or one-time-code fields (D2). */
export function isSensitiveInputDescriptor(descriptor: {
  type?: string;
  autocomplete?: string;
  name?: string;
  id?: string;
}): boolean {
  const type = (descriptor.type ?? '').toLowerCase();
  if (type === 'password') {
    return true;
  }

  const autocomplete = (descriptor.autocomplete ?? '').toLowerCase();
  if (
    autocomplete.includes('password') ||
    autocomplete === 'one-time-code'
  ) {
    return true;
  }

  const label = `${descriptor.name ?? ''} ${descriptor.id ?? ''}`.toLowerCase();
  return /password|passwd|otp|one[- ]?time|verification.?code|2-step|totp/.test(
    label,
  );
}