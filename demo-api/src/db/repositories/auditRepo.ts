export interface AuditEventInput {
  actorId: string;
  action: 'SUBSCRIPTION_CANCELLED';
  subscriptionId: string;
  correlationId: string;
}

const auditEvents: Array<AuditEventInput & { recordedAt: string }> = [];

/**
 * Drizzle-style repository stub for non-PII compliance audit events.
 */
export const auditRepo = {
  async recordEvent(event: AuditEventInput): Promise<void> {
    auditEvents.push({
      ...event,
      recordedAt: new Date().toISOString(),
    });
  },

  async listEvents(): Promise<Array<AuditEventInput & { recordedAt: string }>> {
    return [...auditEvents];
  },
};
