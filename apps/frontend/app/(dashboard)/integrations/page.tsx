"use client";

import { useState, useCallback, useEffect } from "react";

import { useReducedMotion } from "framer-motion";
import { toast } from "sonner";
import {
  MessageSquare,
  CreditCard,
  Calendar,
  ShoppingBag,
  RefreshCw,
  AlertTriangle,
  LayoutGrid,
} from "lucide-react";

import { IntegrationCard } from "@/components/IntegrationCard";
import { IntegrationDialog } from "@/components/IntegrationDialog";
import { SlidePills } from "@/components/bits/SlidePills";
import { integrations, type IntegrationProvider, type IntegrationDefinition } from "@/constant";
import {
  useIntegrations,
  useConnectIntegration,
  useToggleIntegration,
  useDisconnectIntegration,
  useWhatsAppConnect,
  useWhatsAppToggle,
  useWhatsAppDisconnect,
  useInstagramConnect,
  useInstagramToggle,
  useInstagramDisconnect,
} from "@/hooks/integration";

// ─── Category config ─────────────────────────────────────────────────────────

const CATEGORIES: {
  key: string;
  label: string;
  icon: React.ReactNode;
  description: string;
}[] = [
  {
    key: "messaging",
    label: "Messaging",
    icon: <MessageSquare size={16} />,
    description: "Automate customer conversations",
  },
  {
    key: "payment",
    label: "Payments",
    icon: <CreditCard size={16} />,
    description: "Only one payment gateway can be on at a time",
  },
  {
    key: "scheduling",
    label: "Scheduling",
    icon: <Calendar size={16} />,
    description: "Sync calendars and bookings",
  },
  {
    key: "ecommerce",
    label: "E-commerce",
    icon: <ShoppingBag size={16} />,
    description: "Sync products and orders",
  },
];

// ─── Page ─────────────────────────────────────────────────────────────────────

const Page = () => {
  const { integrations: connectedIntegrations, isLoading, error, refetch } = useIntegrations();

  const { connect } = useConnectIntegration();
  const { toggle, togglingId } = useToggleIntegration(refetch);
  const { disconnect } = useDisconnectIntegration(refetch);
  const { toggleWhatsApp, toggling: togglingWhatsApp } = useWhatsAppToggle(refetch);
  const { disconnectWhatsApp } = useWhatsAppDisconnect(refetch);
  const whatsappConnect = useWhatsAppConnect(refetch);
  const { toggleInstagram, toggling: togglingInstagram } = useInstagramToggle(refetch);
  const { disconnectInstagram } = useInstagramDisconnect(refetch);
  const instagramConnect = useInstagramConnect();

  // Dialog state: which provider's dialog is open
  const [openDialog, setOpenDialog] = useState<IntegrationProvider | null>(null);
  // Track if reconfiguring an existing connection
  const [reconfigureId, setReconfigureId] = useState<string | null>(null);
  const [tab, setTab] = useState("all");
  const reduceMotion = useReducedMotion();

  // ── Derived state ────────────────────────────────────────────────────────

  const getStatus = useCallback(
    (name: string) => connectedIntegrations.find((i) => i.name.toLowerCase() === name.toLowerCase()),
    [connectedIntegrations],
  );

  // Payment conflict: is the OTHER payment provider currently active?
  const stripeStatus = getStatus("Stripe");
  const razorpayStatus = getStatus("Razorpay");
  const isPaymentConflict = (provider: string) => {
    if (provider === "stripe") return !!razorpayStatus?.isActive;
    if (provider === "razorpay") return !!stripeStatus?.isActive;
    return false;
  };

  const activePaymentCount = [stripeStatus, razorpayStatus].filter((s) => s?.isActive).length;

  // ── Handlers ─────────────────────────────────────────────────────────────

  const handleConnect = (integration: IntegrationDefinition) => {
    if (integration.provider === "whatsapp") {
      whatsappConnect();
    } else if (integration.provider === "instagram") {
      instagramConnect();
    } else {
      setOpenDialog(integration.provider);
      setReconfigureId(null);
    }
  };

  const handleConfigure = (integration: IntegrationDefinition, id: string) => {
    setOpenDialog(integration.provider);
    setReconfigureId(id);
  };

  const handleDialogSubmit = async (
    provider: Exclude<IntegrationProvider, "whatsapp" | "instagram">,
    data: Record<string, string>,
  ) => {
    await connect(provider, data, refetch);
  };

  // ─────────────────────────────────────────────────────────────────────────

  const visibleCategories = tab === "all" ? CATEGORIES : CATEGORIES.filter((c) => c.key === tab);

  const activeCount = connectedIntegrations.filter((i) => i.isActive).length;
  let cardIndex = 0;

  // OAuth return params from the Instagram connect round-trip.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const connected = params.get("connected");
    const igError = params.get("ig_error");
    if (connected === "instagram") {
      toast.success("Instagram connected successfully");
      refetch();
    } else if (igError) {
      const messages: Record<string, string> = {
        no_ig_account:
          "No business or creator Instagram account found on your Pages — link one first, then retry.",
        personal_account:
          "That Instagram account is personal — switch it to business or creator in Instagram settings, then retry.",
        access_denied: "Instagram login was cancelled before finishing.",
        session_expired: "Your session expired — please sign in again, then retry.",
        invalid_state: "Instagram login expired — please try again.",
        not_configured: "Instagram login is not configured on the server.",
        token_exchange_failed: "Meta refused the login — please try again.",
        connect_failed: "Instagram connection failed — please try again.",
      };
      toast.error(messages[igError] ?? "Instagram connection failed");
    }
    if (connected || igError) {
      window.history.replaceState(null, "", window.location.pathname);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="relative p-6 max-w-7xl mx-auto space-y-7">
      <header className="sp-directory-heading">
        <div>
          <p className="sp-label mb-2">Connected apps</p>
          <h1>Integrations</h1>
          <p className="mt-2 text-ink/60">
            {isLoading
              ? "Checking connections…"
              : error
                ? "Connection status unavailable"
                : `${connectedIntegrations.length} connected · ${activeCount} active`}
          </p>
        </div>
        <button
          className="sp-btn"
          aria-label="Refresh integrations"
          disabled={isLoading}
          onClick={refetch}
        >
          <RefreshCw size={15} className={isLoading ? "animate-spin" : ""} /> Refresh
        </button>
      </header>
      <SlidePills
        id="integrations-tabs"
        size="sm"
        value={tab}
        onChange={setTab}
        options={[
          { value: "all", label: "All", icon: <LayoutGrid size={13} /> },
          ...CATEGORIES.map((c) => ({ value: c.key, label: c.label, icon: c.icon })),
        ]}
      />
      {/* Payment conflict banner */}
      {activePaymentCount > 1 && (
        <div className="relative flex items-center gap-3 px-5 py-3.5 rounded-[1.4rem] bg-amber-500/10 text-sm text-amber-700">
          <AlertTriangle size={16} className="shrink-0" />
          <span>
            Two payment gateways are on. Only one can take payments at a time — switch one off.
          </span>
        </div>
      )}

      {/* Error state */}
      {error && (
        <div className="relative flex items-center gap-3 px-5 py-3.5 rounded-[1.4rem] bg-red-500/10 text-sm text-red-700">
          <AlertTriangle size={16} className="shrink-0" />
          <span>{error}</span>
          <button onClick={refetch} className="ml-auto underline underline-offset-2 text-xs font-medium">
            Retry
          </button>
        </div>
      )}

      {/* Loading skeleton */}
      {isLoading && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-52 rounded-[1.4rem] bg-ink/[0.045] animate-pulse" />
          ))}
        </div>
      )}

      {/* Integration sections */}
      {!isLoading && !error && (
        <div key={tab} className="relative">
          {visibleCategories.map((cat) => {
            const catIntegrations = integrations.filter((i) => i.category === cat.key);
            if (catIntegrations.length === 0) return null;

            return (
              <section key={cat.key} className="sp-connections">
                <div>
                  <h2>{cat.label}</h2>
                  <p>{cat.description}</p>
                </div>
                <div>
                  {catIntegrations.map((integration) => {
                    const status = getStatus(integration.name);
                    const isConnected = !!status;
                    const isActive = status?.isActive ?? false;
                    const isWhatsapp = integration.provider === "whatsapp";
                    const isInstagram = integration.provider === "instagram";
                    const isOAuth = isWhatsapp || isInstagram;
                    const conflict =
                      integration.category === "payment" && isPaymentConflict(integration.provider);
                    const busy = isWhatsapp
                      ? togglingWhatsApp
                      : isInstagram
                        ? togglingInstagram
                        : togglingId === status?.id;
                    const idx = cardIndex++;

                    return (
                      <IntegrationCard
                        key={integration.name}
                        name={integration.name}
                        description={integration.description}
                        icon={integration.icon}
                        category={integration.category}
                        integrationId={status?.id}
                        isConnected={isConnected}
                        isActive={isActive}
                        isPaymentConflict={conflict}
                        isBusy={busy}
                        index={idx}
                        reduceMotion={!!reduceMotion}
                        onConnect={() => handleConnect(integration)}
                        onToggle={() => {
                          if (isWhatsapp) return toggleWhatsApp();
                          if (isInstagram) return toggleInstagram();
                          if (status?.id) toggle(status.id, !isActive);
                        }}
                        onDisconnect={
                          isConnected
                            ? () => {
                                if (isWhatsapp) return disconnectWhatsApp();
                                if (isInstagram) return disconnectInstagram();
                                if (status?.id) disconnect(status.id, integration.name);
                              }
                            : undefined
                        }
                        onConfigure={
                          isConnected && !isOAuth
                            ? () => status?.id && handleConfigure(integration, status.id)
                            : undefined
                        }
                      />
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      )}

      {/* Dialogs */}
      {openDialog && openDialog !== "whatsapp" && openDialog !== "instagram" && (
        <IntegrationDialog
          provider={openDialog}
          isOpen={!!openDialog}
          isReconnecting={!!reconfigureId}
          onClose={() => {
            setOpenDialog(null);
            setReconfigureId(null);
          }}
          onSubmit={(data) =>
            handleDialogSubmit(
              openDialog as Exclude<IntegrationProvider, "whatsapp" | "instagram">,
              data,
            )
          }
        />
      )}
    </div>
  );
};

export default Page;
