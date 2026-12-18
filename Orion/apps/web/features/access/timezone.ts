"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { crmApi } from "@/shared/lib/api-client";
import { browserTimeZone, DEFAULT_TIME_ZONE, isTimeZone, setPreferredTimeZone } from "@/shared/lib/timezone";
import { useMe, type Me } from "./api";

const noopSubscribe = () => () => {};

/**
 * The one zone ORION shows times in: the person's own (from /auth/me), else
 * this browser's. The server falls back the same way, but to the workspace's
 * zone first; the browser's zone is sent once (below), so they soon agree.
 */
export function useTimeZone(): string {
  const me = useMe().data;
  const browser = useSyncExternalStore(noopSubscribe, browserTimeZone, () => DEFAULT_TIME_ZONE);
  return isTimeZone(me?.timezone) ? me.timezone : browser;
}

const askedKey = (userId: string) => `orion.timezone.asked.${userId}`;

/** Note that this person's zone was chosen (or offered) here, so it isn't sent again. */
export function markTimeZoneChosen(userId: string) {
  try {
    window.localStorage.setItem(askedKey(userId), "1");
  } catch {
    // private mode: the in-memory guard below still holds for this visit
  }
}

function alreadyAsked(userId: string) {
  try {
    return window.localStorage.getItem(askedKey(userId)) === "1";
  } catch {
    return false;
  }
}

/**
 * Saves the browser's zone, once, for someone who has never picked one. Picking
 * "Workspace default" in Settings later is respected: it is not sent again.
 */
export function useRememberTimeZone() {
  const client = useQueryClient();
  const me = useMe().data;
  const sent = useRef(false);
  useEffect(() => setPreferredTimeZone(me?.timezone), [me?.timezone]);
  useEffect(() => {
    if (!me || me.timezone || sent.current || alreadyAsked(me.user_id)) return;
    const zone = browserTimeZone();
    if (!isTimeZone(zone)) return;
    sent.current = true;
    markTimeZoneChosen(me.user_id);
    crmApi<Me>("/api/v1/auth/me", { method: "PATCH", body: { timezone: zone } })
      .then((next) => client.setQueryData(["orion", "access", "me"], next))
      .catch(() => {}); // a nicety: times still show in the browser's zone
  }, [me, client]);
}
