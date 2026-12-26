"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useEffect } from "react";

import { trpc } from "~/trpc/client";

// Switching accounts does a full page load, so nothing cached for one user is shown to the next.
export function useSignUp() {
    return trpc.auth.createUserWithEmailAndPassword.useMutation({
        onSuccess: () => window.location.assign("/settings/integrations"),
    });
}

export function useSignIn() {
    return trpc.auth.signInUserWithEmailAndPassword.useMutation({
        onSuccess: () => window.location.assign("/settings/integrations"),
    });
}

export function useSignOut() {
    const queryClient = useQueryClient();

    return trpc.auth.signOut.useMutation({
        onSuccess: () => {
            // The Back button can restore this page from memory, so empty the cache too.
            queryClient.clear();
            window.location.replace("/login");
        },
    });
}

export function useLoggedInUser() {
    return trpc.auth.getLoggedInUserInfo.useQuery(undefined, {
        retry: false,
        staleTime: 5 * 60 * 1000,
        refetchOnWindowFocus: false,
    });
}

export function useRequireAuth() {
    const router = useRouter();
    const query = useLoggedInUser();

    useEffect(() => {
        if (!query.isLoading && !query.isFetching && query.isFetched && !query.data) {
            router.push("/login");
        }
    }, [query.isLoading, query.isFetching, query.isFetched, query.data, router]);

    return query;
}
