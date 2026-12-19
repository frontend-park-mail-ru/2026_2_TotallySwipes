import { getSuperlikesBalance } from './api/api.js';
import type { SuperlikesBalance } from './api/api.types.js';

export type SuperlikesBalanceStore = ReturnType<typeof createSuperlikesBalance>;

export function createSuperlikesBalance() {
    let balanceRequest: Promise<SuperlikesBalance | null> | null = null;
    let currentBalance: SuperlikesBalance | null = null;
    let balanceSubscription: { handler: (balance: SuperlikesBalance) => void } | null = null;

    function applySuperlikesBalance(balance: SuperlikesBalance): void {
        if (currentBalance && balance.version <= currentBalance.version) return;

        currentBalance = balance;
        if (balanceSubscription) balanceSubscription.handler(balance);
    }

    function subscribeToSuperlikesBalance(
        handler: (balance: SuperlikesBalance) => void,
    ): () => void {
        const subscription = { handler };
        balanceSubscription = subscription;
        if (currentBalance) handler(currentBalance);

        return () => {
            if (balanceSubscription === subscription) balanceSubscription = null;
        };
    }

    function loadSuperlikesBalance(): Promise<SuperlikesBalance | null> {
        if (currentBalance) return Promise.resolve(currentBalance);
        return balanceRequest ?? refreshSuperlikesBalance();
    }

    function refreshSuperlikesBalance(): Promise<SuperlikesBalance | null> {
        const request: Promise<SuperlikesBalance | null> = getSuperlikesBalance()
            .then((balance) => {
                if (balanceRequest !== request) return null;

                applySuperlikesBalance(balance);
                return currentBalance;
            })
            .catch((error) => {
                if (balanceRequest !== request) return null;
                throw error;
            })
            .finally(() => {
                if (balanceRequest === request) balanceRequest = null;
            });

        balanceRequest = request;
        return request;
    }

    function clearSuperlikesBalance(): void {
        balanceRequest = null;
        currentBalance = null;
    }

    return {
        applySuperlikesBalance,
        subscribeToSuperlikesBalance,
        loadSuperlikesBalance,
        refreshSuperlikesBalance,
        clearSuperlikesBalance,
    };
}
