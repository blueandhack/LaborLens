// Presentation helpers also run outside React, including in the English prerender.
export function formatMessage(message, ...values) {
  return values.length && typeof message === 'string'
    ? message.replace(/\{(\d+)\}/g, (_, index) => values[index])
    : message;
}
