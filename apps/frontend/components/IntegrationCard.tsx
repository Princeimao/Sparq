"use client";

import Image from "next/image";
import { motion } from "framer-motion";
import { Loader2, Settings2, Unplug } from "lucide-react";
import { cn } from "@/lib/utils";

export type IntegrationCardProps = {
  name: string;
  description: string;
  icon: string;
  category: "messaging" | "payment" | "scheduling" | "ecommerce";
  // State from backend
  integrationId?: string;
  isConnected?: boolean;
  isActive?: boolean;
  // Payment exclusivity: when true, this card's toggle is disabled
  isPaymentConflict?: boolean;
  isBusy?: boolean;
  // Entrance animation
  index?: number;
  reduceMotion?: boolean;
  // Callbacks
  onConnect: () => void;
  onToggle: () => void;
  onDisconnect?: () => void;
  onConfigure?: () => void;
};

const EASE = [0.22, 1, 0.36, 1] as const;

export function IntegrationCard({
  name,
  description,
  icon,
  integrationId: _integrationId,
  isConnected = false,
  isActive = false,
  isPaymentConflict = false,
  isBusy = false,
  index = 0,
  reduceMotion = false,
  onConnect,
  onToggle,
  onDisconnect,
  onConfigure,
}: IntegrationCardProps) {
  void _integrationId;
  const toggleDisabled = isBusy || (isPaymentConflict && !isActive);

  return (
    <motion.div
      data-int-card
      initial={reduceMotion ? false : { opacity: 0, y: 18 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{
        delay: Math.min(index * 0.06, 0.42),
        duration: 0.45,
        ease: EASE,
      }}
      className="sp-connection"
    >
      <motion.div
        className="sp-provider-mark"
        whileHover={reduceMotion ? undefined : { rotate: -6, scale: 1.12 }}
        transition={{ type: "spring", stiffness: 410, damping: 13 }}
      >
        <Image src={icon} alt="" width={28} height={28} className="size-7 object-contain" />
      </motion.div>
      <div>
        <div className="flex gap-3 items-center flex-wrap">
          <h3>{name}</h3>
          {isConnected && (
            <span className="sp-connection-state" data-active={isActive}>
              {isActive ? "Active" : "Paused"}
            </span>
          )}
        </div>
        <p className="mt-1 leading-relaxed text-[13px] text-ink/65">{description}</p>
        {isPaymentConflict && !isActive && (
          <p className="text-xs text-amber-800 mt-2">Turn off the other payment gateway first.</p>
        )}
      </div>
      {!isConnected ? (
        <motion.button
          className="sp-btn"
          disabled={isPaymentConflict || isBusy}
          whileTap={{ scale: 0.97 }}
          onClick={onConnect}
          aria-label={`Connect ${name}`}
        >
          Connect
        </motion.button>
      ) : (
        <div className="flex items-center gap-3">
          {onConfigure && (
            <button
              className="sp-icon"
              onClick={onConfigure}
              aria-label={`Edit ${name} settings`}
              title="Configure"
            >
              <Settings2 size={17} />
            </button>
          )}
          {onDisconnect && (
            <button
              className="sp-icon hover:text-red-700"
              onClick={onDisconnect}
              aria-label={`Disconnect ${name}`}
              title="Disconnect"
            >
              <Unplug size={17} />
            </button>
          )}
          {isBusy ? (
            <Loader2 className="animate-spin" size={18} />
          ) : (
            <button
              type="button"
              role="switch"
              aria-checked={isActive}
              disabled={toggleDisabled}
              aria-label={`Turn ${name} ${isActive ? "off" : "on"}`}
              onClick={onToggle}
              className={cn(
                "flex items-center w-12 h-7 p-1 rounded-full disabled:opacity-50",
                isActive ? "bg-brand" : "bg-stone-300",
              )}
            >
              <motion.span
                className="block size-5 bg-white shadow-sm rounded-full"
                initial={false}
                animate={{ x: isActive ? 20 : 0 }}
                whileTap={{ scaleX: 1.25 }}
                transition={{ type: "spring", stiffness: 530, damping: 22 }}
              />
            </button>
          )}
        </div>
      )}
    </motion.div>
  );
}
