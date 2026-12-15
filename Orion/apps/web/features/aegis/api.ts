import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { crmApi } from "@/shared/lib/api-client";

/** ORION AEGIS: departments, permission matrix, policies, agents (CRM API: /api/v1/aegis). */

const API = "/api/v1/aegis";

export interface AegisOverview {
  levels: { level: number; name: string; people: number }[];
  departments: {
    id: string;
    name: string;
    description: string | null;
    managers: { id: string; name: string; email: string }[];
    teams: { id: string; name: string }[];
  }[];
  unassigned_teams: { id: string; name: string }[];
  you: { level: number; level_name: string };
}

export interface Matrix {
  levels: string[];
  rows: { permission: string; description: string; levels: Record<string, boolean> }[];
}

export interface Policy {
  id: string;
  effect: "allow" | "deny";
  permission: string;
  user_id: string | null;
  agent_id: string | null;
  reason: string;
  expires_at: string | null;
  active: boolean;
}

export interface Agent {
  id: string;
  name: string;
  description: string | null;
  owner_id: string;
  capabilities: string[];
  permissions: string[];
  effective_permissions: string[];
  is_active: boolean;
}

const keys = { all: ["aegis"] as const };

export const useAegisOverview = () =>
  useQuery({ queryKey: [...keys.all, "overview"], queryFn: () => crmApi<AegisOverview>(`${API}/overview`) });
export const useMatrix = () =>
  useQuery({ queryKey: [...keys.all, "matrix"], queryFn: () => crmApi<Matrix>(`${API}/matrix`), staleTime: 300_000 });
export const usePolicies = () =>
  useQuery({ queryKey: [...keys.all, "policies"], queryFn: () => crmApi<Policy[]>(`${API}/policies`) });
export const useAgents = () =>
  useQuery({ queryKey: [...keys.all, "agents"], queryFn: () => crmApi<Agent[]>(`${API}/agents`) });

export function useAegisMutations() {
  const client = useQueryClient();
  const onSuccess = () => client.invalidateQueries({ queryKey: keys.all });
  return {
    createDepartment: useMutation({
      mutationFn: (body: { name: string; description?: string }) =>
        crmApi(`${API}/departments`, { method: "POST", body }),
      onSuccess,
    }),
    deleteDepartment: useMutation({
      mutationFn: (id: string) => crmApi(`${API}/departments/${id}`, { method: "DELETE" }),
      onSuccess,
    }),
    setManagers: useMutation({
      mutationFn: ({ id, user_ids }: { id: string; user_ids: string[] }) =>
        crmApi(`${API}/departments/${id}/managers`, { method: "PUT", body: { user_ids } }),
      onSuccess,
    }),
    placeTeam: useMutation({
      mutationFn: ({ team, department_id }: { team: string; department_id: string | null }) =>
        crmApi(`${API}/teams/${team}/department`, { method: "PUT", body: { department_id } }),
      onSuccess,
    }),
    createPolicy: useMutation({
      mutationFn: (body: {
        effect: "allow" | "deny";
        permission: string;
        user_id?: string;
        agent_id?: string;
        reason: string;
        hours?: number;
      }) => crmApi<Policy>(`${API}/policies`, { method: "POST", body }),
      onSuccess,
    }),
    revokePolicy: useMutation({
      mutationFn: (id: string) => crmApi<Policy>(`${API}/policies/${id}/revoke`, { method: "POST" }),
      onSuccess,
    }),
    createAgent: useMutation({
      mutationFn: (body: { name: string; description?: string; capabilities: string[]; permissions: string[] }) =>
        crmApi<Agent>(`${API}/agents`, { method: "POST", body }),
      onSuccess,
    }),
    revokeAgent: useMutation({
      mutationFn: (id: string) => crmApi<Agent>(`${API}/agents/${id}/revoke`, { method: "POST" }),
      onSuccess,
    }),
  };
}
