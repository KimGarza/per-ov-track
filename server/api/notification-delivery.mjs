export function notificationDelivery(environment, inbox) {
  if (environment === 'prod') return { enabled: true, recipient: null };
  const recipient = typeof inbox === 'string' ? inbox.trim().toLowerCase() : '';
  return environment === 'dev' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)
    ? { enabled: true, recipient } : { enabled: false, recipient: null };
}
