"use client";

import { trpc } from "~/trpc/client";

export function useIntegrationStatus() {
    // Access can be lost at any time on Google's side, so check again whenever a page opens.
    return trpc.integration.getStatus.useQuery(undefined, { staleTime: 0 });
}

export function useConnectUrl() {
    const utils = trpc.useUtils();

    return trpc.integration.getConnectUrl.useMutation({
        onSuccess: () => {
            void utils.integration.getStatus.invalidate();
        },
    });
}

export function useDisconnectIntegration() {
    const utils = trpc.useUtils();

    return trpc.integration.disconnect.useMutation({
        onSuccess: async (_data, { plugin }) => {
            void (plugin === "gmail" ? utils.gmail : utils.calendar).invalidate();
            await utils.integration.getStatus.invalidate();
        },
    });
}
