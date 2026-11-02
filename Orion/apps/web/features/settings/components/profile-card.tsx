"use client";

import { useEffect, useState } from "react";
import { ExternalLink } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/shared/components/ui/card";
import { Input } from "@/shared/components/ui/input";
import { Badge } from "@/shared/components/ui/badge";
import { Avatar, AvatarFallback } from "@/shared/components/ui/avatar";
import { crmApi } from "@/shared/lib/api-client";
import { aakaarioUrl } from "@/shared/lib/aakaario";
import { useAuthStore } from "@/store/auth-store";

interface Me {
  user_id: string;
  email: string;
  full_name?: string;
  permissions: string[];
  plan?: string | null;
}

const PLAN_LABEL: Record<string, string> = { orion_basic: "ORION Basic", orion_pro: "ORION Pro" };

function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase() || "?";
}

/**
 * The signed-in person. ORION accounts come from AakaarIO (single sign-on), so
 * name and email are AakaarIO's and are edited there, not here.
 */
export function ProfileCard() {
  const user = useAuthStore((s) => s.user);
  const [me, setMe] = useState<Me | null>(null);

  useEffect(() => {
    let live = true;
    crmApi<Me>("/api/v1/auth/me")
      .then((m) => {
        if (!live) return;
        setMe(m);
        // Sessions started before /me returned a name stored the email as the name.
        const st = useAuthStore.getState();
        if (st.user && m.full_name && st.user.fullName !== m.full_name) {
          useAuthStore.setState({ user: { ...st.user, fullName: m.full_name } });
        }
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);

  const email = me?.email ?? user?.email ?? "";
  const name = me?.full_name || (user?.fullName && user.fullName !== email ? user.fullName : "") || email.split("@")[0] || "";
  const [first, ...rest] = name.split(/\s+/);
  const plan = me?.plan ? PLAN_LABEL[me.plan] ?? me.plan : null;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Profile</CardTitle>
        <CardDescription>Your AakaarIO account, used to sign in to ORION</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex items-center gap-4">
          <Avatar className="h-16 w-16">
            <AvatarFallback className="text-lg">{initials(name || email)}</AvatarFallback>
          </Avatar>
          <div className="min-w-0">
            <p className="truncate font-medium">{name || "—"}</p>
            <p className="truncate text-sm text-muted-foreground">{email || "—"}</p>
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <label className="text-xs font-medium text-muted-foreground">First name</label>
            <Input value={first ?? ""} readOnly disabled />
          </div>
          <div className="space-y-2">
            <label className="text-xs font-medium text-muted-foreground">Last name</label>
            <Input value={rest.join(" ")} readOnly disabled />
          </div>
        </div>
        <div className="space-y-2">
          <label className="text-xs font-medium text-muted-foreground">Email</label>
          <Input value={email} readOnly disabled />
        </div>
        {plan && <Badge>{plan}</Badge>}
        <a
          href={aakaarioUrl("/settings")}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline"
        >
          Edit your name and email in AakaarIO settings
          <ExternalLink className="h-3.5 w-3.5" />
        </a>
      </CardContent>
    </Card>
  );
}
