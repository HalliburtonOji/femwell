// A failed acknowledgement never proves that a keep exists or that it was removed.
export function completeSavedReceipt(value) {
  return !!value && !value.error && !value.partial && !value.failed && !value.partialFailure &&
    value.success !== false && value.ok !== false && value.confirmed !== false && value.saved !== false &&
    !["partial", "failed", "error"].includes(value.status);
}
