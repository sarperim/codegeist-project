export interface SubscriptionRecord {
  id: string;
  accountId: string;
  status: 'ACTIVE' | 'PENDING_CANCELLATION' | 'CANCELLED';
  gracePeriodEndsAt: string | null;
}

const subscriptions = new Map<string, SubscriptionRecord>([
  [
    'sub_123',
    {
      id: 'sub_123',
      accountId: 'acct_42',
      status: 'ACTIVE',
      gracePeriodEndsAt: null,
    },
  ],
]);

/**
 * Drizzle-style repository stub for subscription persistence.
 */
export const subscriptionRepo = {
  async findById(id: string): Promise<SubscriptionRecord | null> {
    return subscriptions.get(id) ?? null;
  },

  async markPendingCancellation(
    id: string,
    gracePeriodEndsAt: string
  ): Promise<SubscriptionRecord | null> {
    const existing = subscriptions.get(id);
    if (!existing) {
      return null;
    }
    const updated: SubscriptionRecord = {
      ...existing,
      status: 'PENDING_CANCELLATION',
      gracePeriodEndsAt,
    };
    subscriptions.set(id, updated);
    return updated;
  },
};
