"use client";

import { useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/shared/components/ui/card";
import { crmApi } from "@/shared/lib/api-client";
import { friendlyError } from "@/shared/lib/friendly-error";
import { allTimeZones, browserTimeZone, DEFAULT_TIME_ZONE, offsetLabel } from "@/shared/lib/timezone";
import { ADMIN, useMe, type Me } from "@/features/access/api";
import { markTimeZoneChosen } from "@/features/access/timezone";

const select =
  "orion-glass-control mt-1.5 h-10 w-full rounded-lg px-3 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-primary/50 disabled:opacity-50";

/**
 * Which time zone ORION shows the calendar, due dates, emails and Nova in.
 * Yours wins; the workspace default (Admins set it) covers people who never
 * picked one.
 */
export function TimeZoneCard() {
  const client = useQueryClient();
  const me = useMe().data;
  const zones = useMemo(() => allTimeZones(), []);
  const [busy, setBusy] = useState<"mine" | "workspace" | null>(null);

  async function save(field: "timezone" | "workspace_timezone", value: string) {
    setBusy(field === "timezone" ? "mine" : "workspace");
    if (me && field === "timezone") markTimeZoneChosen(me.user_id);
    try {
      const next = await crmApi<Me>("/api/v1/auth/me", { method: "PATCH", body: { [field]: value } });
      client.setQueryData(["orion", "access", "me"], next);
      toast.success("Time zone saved");
    } catch (caught) {
      toast.error(friendlyError(caught));
    } finally {
      setBusy(null);
    }
  }

  const label = (zone: string) => `${zone.replaceAll("_", " ")} (${offsetLabel(zone)})`;
  const options = (current: string | null | undefined) =>
    (current && !zones.includes(current) ? [current, ...zones] : zones).map((zone) => (
      <option key={zone} value={zone}>
        {label(zone)}
      </option>
    ));

  return (
    <Card>
      <CardHeader>
        <CardTitle>Time zone</CardTitle>
        <CardDescription>
          Used for your calendar, due dates, emails and Nova. This browser is on {browserTimeZone().replaceAll("_", " ")}.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4 sm:grid-cols-2">
        <label className="block text-xs text-muted-foreground">
          Your time zone
          <select
            id="settings-timezone"
            className={select}
            disabled={!me || busy !== null}
            value={me?.timezone ?? ""}
            onChange={(e) => void save("timezone", e.target.value)}
          >
            <option value="">Workspace default ({(me?.workspace_timezone ?? DEFAULT_TIME_ZONE).replaceAll("_", " ")})</option>
            {options(me?.timezone)}
          </select>
        </label>
        {me && me.level >= ADMIN ? (
          <label className="block text-xs text-muted-foreground">
            Workspace default
            <select
              id="settings-workspace-timezone"
              className={select}
              disabled={busy !== null}
              value={me.workspace_timezone ?? ""}
              onChange={(e) => void save("workspace_timezone", e.target.value)}
            >
              <option value="">Not set ({DEFAULT_TIME_ZONE.replaceAll("_", " ")})</option>
              {options(me.workspace_timezone)}
            </select>
          </label>
        ) : null}
      </CardContent>
    </Card>
  );
}
