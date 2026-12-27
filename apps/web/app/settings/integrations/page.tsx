"use client";

import { useState, type ReactNode } from "react";

import { WorkspaceShell } from "~/components/workspace/shell";
import {
    MiniouButton,
    MiniouButtonLink,
    MiniouLoading,
    MiniouPanel,
} from "~/components/ui/miniou";
import { MiniouModal } from "~/components/ui/modal";
import { useRequireAuth } from "~/hooks/api/auth";
import {
    useConnectUrl,
    useDisconnectIntegration,
    useIntegrationStatus,
} from "~/hooks/api/integration";
import { cn } from "~/lib/cn";

function IntegrationCard({
    icon,
    title,
    description,
    connected,
    needsReconnect,
    href,
    onConnect,
    connectPending,
    onDisconnect,
    disconnectPending,
    error,
}: {
    icon: ReactNode;
    title: string;
    description: string;
    connected: boolean;
    needsReconnect: boolean;
    href: string;
    onConnect: () => void;
    connectPending?: boolean;
    onDisconnect: () => void;
    disconnectPending: boolean;
    error?: string;
}) {
    return (
        <MiniouPanel glow={connected} className="flex h-full flex-col p-5">
            <div className="grid flex-1 grid-cols-[2.75rem_minmax(0,1fr)] gap-x-4">
                <div
                    className={cn(
                        "flex h-11 w-11 items-center justify-center rounded-xl border",
                        connected
                            ? "border-accent/30 bg-accent-soft text-accent"
                            : "border-border bg-muted-surface text-muted",
                    )}
                >
                    {icon}
                </div>
                <div className="min-w-0">
                    <div className="flex min-h-11 flex-wrap items-center gap-x-2 gap-y-1">
                        <h3 className="font-semibold leading-none">{title}</h3>
                        <span
                            className={cn(
                                "rounded-full px-2.5 py-0.5 text-xs font-medium",
                                connected
                                    ? "bg-accent-soft text-accent"
                                    : "bg-muted-surface text-muted",
                            )}
                        >
                            {connected ? "Connected" : needsReconnect ? "Reconnect needed" : "Not connected"}
                        </span>
                    </div>
                    <p className="mt-2 text-sm leading-relaxed text-muted">
                        {needsReconnect
                            ? `Google no longer lets miniou use your ${title}. Reconnect and tick every permission Google asks for.`
                            : description}
                    </p>
                </div>
            </div>

            <div className="mt-4 border-t border-border pt-4">
                <div className="flex flex-wrap gap-2">
                    {connected ? (
                        <MiniouButtonLink href={href} size="sm" className="inline-flex">
                            Open {title}
                        </MiniouButtonLink>
                    ) : (
                        <MiniouButton
                            type="button"
                            size="sm"
                            className="inline-flex"
                            onClick={onConnect}
                            disabled={connectPending}
                        >
                            {connectPending ? "Connecting…" : needsReconnect ? "Reconnect" : "Connect"}
                        </MiniouButton>
                    )}
                    {(connected || needsReconnect) && (
                        <MiniouButton
                            type="button"
                            variant="danger"
                            size="sm"
                            onClick={onDisconnect}
                            disabled={disconnectPending}
                        >
                            {disconnectPending ? "Disconnecting…" : "Disconnect"}
                        </MiniouButton>
                    )}
                </div>
                {error && <p className="mt-3 text-sm text-destructive">{error}</p>}
            </div>
        </MiniouPanel>
    );
}

function GmailIcon() {
    return (
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.75">
            <path d="M4 6h16v12H4z" />
            <path d="M4 7l8 6 8-6" />
        </svg>
    );
}

function CalendarIcon() {
    return (
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.75">
            <rect x="3" y="4" width="18" height="18" rx="2" />
            <path d="M16 2v4M8 2v4M3 10h18" />
        </svg>
    );
}

const PLAN_FEATURES = [
    "Gmail inbox & send via AI chat",
    "Google Calendar scheduling",
    "Natural language commands",
    "Multiple chat sessions",
] as const;

export default function IntegrationsPage() {
    const { data: user, isLoading: userLoading } = useRequireAuth();
    const { data: status, isLoading: statusLoading } = useIntegrationStatus();
    const gmailConnect = useConnectUrl();
    const calendarConnect = useConnectUrl();
    const gmailDisconnect = useDisconnectIntegration();
    const calendarDisconnect = useDisconnectIntegration();
    const [confirming, setConfirming] = useState<"gmail" | "googlecalendar" | null>(null);
    const confirmingName = confirming === "gmail" ? "Gmail" : "Google Calendar";

    async function connect(plugin: "gmail" | "googlecalendar") {
        const connectUrl = plugin === "gmail" ? gmailConnect : calendarConnect;
        const { url } = await connectUrl.mutateAsync({ plugin });
        window.location.href = url;
    }

    function handleDisconnect() {
        if (!confirming) return;
        (confirming === "gmail" ? gmailDisconnect : calendarDisconnect).mutate({ plugin: confirming });
        setConfirming(null);
    }

    if (userLoading || statusLoading) {
        return (
            <WorkspaceShell activeWorkspace="settings">
                <MiniouLoading />
            </WorkspaceShell>
        );
    }

    return (
        <WorkspaceShell activeWorkspace="settings" mainClassName="min-h-0 overflow-y-auto">
            <div className="pb-4">
                <p className="text-sm font-medium text-muted">Settings</p>
                <h1 className="mt-1 text-2xl font-bold tracking-tight">Integrations</h1>
                {user && <p className="mt-1 text-sm text-muted">Signed in as {user.email}</p>}
            </div>

            <div className="space-y-8 pb-4">
                <section>
                    <h2 className="text-sm font-semibold">Connected services</h2>
                    <p className="mt-1 mb-4 text-sm text-muted">
                        Connect Google so miniou can send email and manage your calendar from chat.
                    </p>
                    <div className="grid gap-4 lg:grid-cols-2 lg:items-stretch">
                        <IntegrationCard
                            icon={<GmailIcon />}
                            title="Gmail"
                            description="Read and send email from your inbox. Powers AI chat and the mail workspace."
                            connected={status?.gmail ?? false}
                            needsReconnect={status?.needsReconnect.includes("gmail") ?? false}
                            href="/mail"
                            onConnect={() => connect("gmail")}
                            connectPending={gmailConnect.isPending}
                            onDisconnect={() => setConfirming("gmail")}
                            disconnectPending={gmailDisconnect.isPending}
                            error={gmailDisconnect.error?.message}
                        />
                        <IntegrationCard
                            icon={<CalendarIcon />}
                            title="Google Calendar"
                            description="View events and schedule meetings. Used by chat and the calendar workspace."
                            connected={status?.googlecalendar ?? false}
                            needsReconnect={status?.needsReconnect.includes("googlecalendar") ?? false}
                            href="/calendar"
                            onConnect={() => connect("googlecalendar")}
                            connectPending={calendarConnect.isPending}
                            onDisconnect={() => setConfirming("googlecalendar")}
                            disconnectPending={calendarDisconnect.isPending}
                            error={calendarDisconnect.error?.message}
                        />
                    </div>
                </section>

                <section>
                    <h2 className="text-sm font-semibold">Pricing & billing</h2>
                    <MiniouPanel className="mt-4 p-5">
                        <div className="flex flex-wrap items-center justify-between gap-4">
                            <div className="min-w-0 flex-1">
                                <h3 className="text-lg font-semibold leading-none">Early access</h3>
                                <p className="mt-2 text-sm leading-relaxed text-muted">
                                    You&apos;re on the free early-access plan while miniou is in beta.
                                </p>
                            </div>
                            <div className="shrink-0 text-right">
                                <p className="text-3xl font-bold leading-none">$0</p>
                                <p className="mt-1 text-xs text-muted">per month</p>
                            </div>
                        </div>

                        <ul className="mt-5 space-y-2 border-t border-border pt-5">
                            {PLAN_FEATURES.map((feature) => (
                                <li key={feature} className="flex items-center gap-2 text-sm text-foreground/80">
                                    <span className="text-accent">✓</span>
                                    {feature}
                                </li>
                            ))}
                        </ul>

                        <div className="mt-5 flex flex-wrap items-center gap-3 border-t border-border pt-5">
                            <MiniouButton type="button" size="sm" disabled>
                                Manage billing
                            </MiniouButton>
                            <span className="text-xs text-muted">Paid plans coming soon</span>
                        </div>
                    </MiniouPanel>
                </section>
            </div>

            <MiniouModal
                open={confirming !== null}
                onClose={() => setConfirming(null)}
                title={`Disconnect ${confirmingName}?`}
            >
                <p className="text-sm leading-relaxed text-muted">
                    This removes miniou&apos;s saved access and its stored copies of your data. Nothing in
                    your Google account is deleted, and you can connect again at any time.
                </p>
                <div className="mt-5 flex justify-end gap-2">
                    <MiniouButton
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={() => setConfirming(null)}
                    >
                        Cancel
                    </MiniouButton>
                    <MiniouButton type="button" variant="danger" size="sm" onClick={handleDisconnect}>
                        Disconnect
                    </MiniouButton>
                </div>
            </MiniouModal>
        </WorkspaceShell>
    );
}
