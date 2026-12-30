"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { useAppSelector } from "@/lib/store";
import { WorkspaceClock } from "@/components/WorkspaceClock";
import AppSidebar from "@/components/AppSidebar";
import FacebookSDK from "@/components/FacebookSDK";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ConfirmProvider } from "@/components/ui/confirm";
import { getOnboarding } from "@/lib/onboarding";

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const { isAuthenticated, isInitialized } = useAppSelector((state) => state.auth);
  const [zone, setZone] = useState<string>();
  const [allowed, setAllowed] = useState(false);

  useEffect(() => {
    if (!isInitialized) return;
    // No session → landing page.
    if (!isAuthenticated) {
      router.replace("/");
      return;
    }
    // Mandatory signup onboarding: incomplete profiles can't use the app.
    let cancelled = false;
    getOnboarding()
      .then((profile) => {
        if (cancelled) return;
        if (profile.onboardingStatus !== "COMPLETED") {
          router.replace("/onboarding");
        } else {
          setZone(profile.timezone || undefined);
          setAllowed(true);
        }
      })
      .catch(() => {
        // Fail toward onboarding, not into the app: a new user whose
        // profile can't be read must land in the signup flow, and the
        // onboarding page itself bounces COMPLETED profiles back here.
        if (!cancelled) router.replace("/onboarding");
      });
    return () => {
      cancelled = true;
    };
  }, [isInitialized, isAuthenticated, router]);

  if (!allowed) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-white">
        <Loader2 className="h-8 w-8 animate-spin text-zinc-400" />
      </div>
    );
  }

  return (
    <TooltipProvider>
      <ConfirmProvider>
        <WorkspaceClock zone={zone} key={zone}>
          <AppSidebar>
            <div className="w-full h-full">
              <div className="sp-surface">
                <FacebookSDK />
                {children}
              </div>
            </div>
          </AppSidebar>
        </WorkspaceClock>
      </ConfirmProvider>
    </TooltipProvider>
  );
}
