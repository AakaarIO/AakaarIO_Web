"use client";

import { useMemo, useState, type FormEvent, type ReactNode } from "react";
import { Check, Copy, KeyRound, Pencil, RefreshCw, Search, Trash2, UserCheck, UserPlus, UserX, X } from "lucide-react";
import { toast } from "sonner";

import { Avatar, AvatarFallback } from "@/shared/components/ui/avatar";
import { useConfirm } from "@/shared/components/ui/confirm-dialog";
import { EmptyState } from "@/shared/components/ui/empty-state";
import { friendlyError } from "@/shared/lib/friendly-error";
import { cn, getInitials } from "@/shared/lib/utils";
import { PersonAccessDialog } from "./person-access";
import {
  ADMIN,
  MANAGER,
  OWNER,
  inviteLink,
  useAccessMutations,
  useInvites,
  usePeopleAccess,
  type Invite,
  type InviteWithLink,
  type LevelOption,
  type PersonAccess,
} from "../api";
import { LevelBadge } from "./level-badge";

const field = "orion-glass-control mt-1.5 h-10 w-full rounded-lg px-3 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-primary";
const iconButton = "grid h-8 w-8 place-items-center rounded-lg text-muted-foreground transition hover:bg-foreground/5 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary";
const day = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short" });

/** What each level can do, shown where the choice is made. */
const CAN: Record<number, string> = {
  5: "Full control, including Admins, the company's name and its plan.",
  4: "Manages everyone below Admin, sees all work and the audit log.",
  3: "Sees the people who report to them, and can invite employees.",
  2: "Sees their own tasks and the teams they lead.",
  1: "Sees their own tasks in the panel.",
};

function Dialog({ title, about, onClose, children }: { title: string; about: string; onClose: () => void; children: ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 grid place-items-center p-4" role="dialog" aria-modal="true" aria-label={title}
      onKeyDown={(event) => { if (event.key === "Escape") onClose(); }}>
      <button type="button" aria-label="Close" tabIndex={-1} onClick={onClose} className="absolute inset-0 bg-black/70 backdrop-blur-sm" />
      <div className="neon-panel relative z-10 max-h-[calc(100dvh-2rem)] w-full max-w-md overflow-y-auto rounded-2xl p-5 shadow-floating">
        <header className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-foreground">{title}</h2>
            <p className="mt-1 text-xs text-muted-foreground">{about}</p>
          </div>
          <button type="button" aria-label="Close" onClick={onClose} className={iconButton}><X className="h-4 w-4" /></button>
        </header>
        {children}
      </div>
    </div>
  );
}

function LevelAndManager({ options, level, onLevel, managerId, onManager, people, self, hint }: {
  options: LevelOption[];
  level: number;
  onLevel: (level: number) => void;
  managerId: string;
  onManager: (id: string) => void;
  people: PersonAccess[];
  /** The person being edited: nobody reports to themselves. */
  self?: string;
  hint?: string;
}) {
  const bosses = people.filter((p) => p.is_active && p.level > level && p.id !== self);
  const valid = bosses.some((p) => p.id === managerId);
  return (
    <>
      <label className="block text-xs text-muted-foreground">
        Level
        <select value={level} onChange={(event) => onLevel(Number(event.target.value))} className={field}>
          {options.map((o) => <option key={o.level} value={o.level}>{o.name}</option>)}
        </select>
        <span className="mt-1.5 block">{CAN[level]}</span>
      </label>
      {level < OWNER ? (
        <label className="block text-xs text-muted-foreground">
          Reports to
          <select value={valid ? managerId : ""} onChange={(event) => onManager(event.target.value)} className={field}>
            <option value="">{hint ?? "Nobody yet"}</option>
            {bosses.map((p) => <option key={p.id} value={p.id}>{p.name} · {p.level_name}</option>)}
          </select>
          <span className="mt-1.5 block">A Manager only sees people who report to them, directly or through someone else.</span>
        </label>
      ) : null}
    </>
  );
}

function Failure({ error }: { error: unknown }) {
  return error ? <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">{friendlyError(error)}</p> : null;
}

function LinkReady({ invite, onClose }: { invite: InviteWithLink; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const link = inviteLink(invite.token);
  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      toast.error("Couldn't copy. Select the link and copy it yourself.");
    }
  }
  return (
    <Dialog
      title={invite.emailed ? "Invitation sent" : "Invitation link ready"}
      about={invite.emailed
        ? `We emailed ${invite.email} an invitation. You can also copy the link and send it yourself.`
        : `ORION couldn't email ${invite.email} right now. Copy the link and send it to them yourself.`}
      onClose={onClose}
    >
      <label className="mt-4 block text-xs text-muted-foreground">
        Link
        <input readOnly value={link} onFocus={(event) => event.target.select()} className={cn(field, "font-mono text-xs")} />
      </label>
      <p className="mt-3 text-xs text-muted-foreground">
        It works once, until {day(invite.expires_at)}, and only for {invite.email}: they confirm that address with a code before they join. We won&apos;t show it again; &ldquo;Renew&rdquo; sends a fresh one and stops this one.
      </p>
      <footer className="mt-5 flex justify-end gap-2">
        <button type="button" onClick={onClose} className="rounded-lg border border-border px-4 py-2 text-xs text-muted-foreground">Done</button>
        <button type="button" autoFocus onClick={copy} className="orion-add-widget flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold">
          {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />} {copied ? "Copied" : "Copy link"}
        </button>
      </footer>
    </Dialog>
  );
}

/** "There are already 3 active Owners": Owner is the top level, so say how many there are. */
function ownerNote(people: PersonAccess[]) {
  const owners = people.filter((p) => p.is_active && p.level === OWNER).length;
  const count = owners === 1 ? "There is already 1 active Owner" : `There are already ${owners} active Owners`;
  return `${count}. Most companies need only one or two; Admin can do nearly everything else.`;
}

function InviteDialog({ options, people, asManager, onClose, onReady }: {
  options: LevelOption[];
  people: PersonAccess[];
  asManager: boolean;
  onClose: () => void;
  onReady: (invite: InviteWithLink) => void;
}) {
  const { invite } = useAccessMutations();
  const confirm = useConfirm();
  const [email, setEmail] = useState("");
  const [level, setLevel] = useState(1);
  const [managerId, setManagerId] = useState("");
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (level === OWNER) {
      const ok = await confirm({ title: `Invite ${email.trim() || "them"} as an Owner?`, description: `They will be able to do everything you can, including changing your access. ${ownerNote(people)}`, confirmLabel: "Invite as Owner" });
      if (!ok) return;
    }
    const valid = people.some((p) => p.id === managerId && p.level > level);
    invite.mutate({ email: email.trim(), level, manager_id: valid ? managerId : null }, { onSuccess: onReady });
  }
  return (
    <Dialog title="Invite someone" about="We email them an invitation. They choose a password and confirm their email with a code, then join on the company's plan." onClose={onClose}>
      <form onSubmit={submit} className="mt-4 space-y-4">
        <label className="block text-xs text-muted-foreground">
          Work email
          <input autoFocus required type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="name@company.com" className={field} />
        </label>
        <LevelAndManager options={options} level={level} onLevel={setLevel} managerId={managerId} onManager={setManagerId} people={people} hint={asManager ? "You" : undefined} />
        <Failure error={invite.error} />
        <footer className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-lg border border-border px-4 py-2 text-xs text-muted-foreground">Cancel</button>
          <button type="submit" disabled={invite.isPending} className="orion-add-widget rounded-lg px-4 py-2 text-xs font-semibold disabled:opacity-60">{invite.isPending ? "Sending…" : "Send invitation"}</button>
        </footer>
      </form>
    </Dialog>
  );
}

function EditDialog({ person, options, people, onClose }: { person: PersonAccess; options: LevelOption[]; people: PersonAccess[]; onClose: () => void }) {
  const { change } = useAccessMutations();
  const confirm = useConfirm();
  const [level, setLevel] = useState(person.level);
  const [managerId, setManagerId] = useState(person.manager_id ?? "");
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (level === OWNER && person.level !== OWNER) {
      const ok = await confirm({ title: `Make ${person.name} an Owner?`, description: `They will be able to do everything you can, including changing your access. ${ownerNote(people)}`, confirmLabel: "Make Owner" });
      if (!ok) return;
    }
    const valid = people.some((p) => p.id === managerId && p.level > level);
    change.mutate(
      { id: person.id, level, manager_id: valid ? managerId : null },
      { onSuccess: (saved) => { toast.success(`${saved.name} is now ${saved.level_name}`); onClose(); } },
    );
  }
  return (
    <Dialog title={person.name} about={person.email} onClose={onClose}>
      <form onSubmit={submit} className="mt-4 space-y-4">
        {person.account_holder ? (
          <p className="text-xs text-muted-foreground">This account holds the company&apos;s plan, so it always stays an Owner.</p>
        ) : (
          <LevelAndManager options={options} level={level} onLevel={setLevel} managerId={managerId} onManager={setManagerId} people={people} self={person.id} />
        )}
        <Failure error={change.error} />
        <footer className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-lg border border-border px-4 py-2 text-xs text-muted-foreground">{person.account_holder ? "Close" : "Cancel"}</button>
          {person.account_holder ? null : (
            <button type="submit" disabled={change.isPending} className="orion-add-widget rounded-lg px-4 py-2 text-xs font-semibold disabled:opacity-60">{change.isPending ? "Saving…" : "Save access"}</button>
          )}
        </footer>
      </form>
    </Dialog>
  );
}

function OpenInvites({ invites, onLink }: { invites: Invite[]; onLink: (invite: InviteWithLink) => void }) {
  const { renew, revoke } = useAccessMutations();
  const confirm = useConfirm();
  if (!invites.length) return null;
  async function onRevoke(invite: Invite) {
    if (!(await confirm({ title: `Cancel the invitation for ${invite.email}?`, description: "Their link stops working straight away.", confirmLabel: "Cancel invitation", cancelLabel: "Keep it" }))) return;
    revoke.mutate(invite.id, { onSuccess: () => toast.success("Invitation cancelled"), onError: (error) => toast.error(friendlyError(error)) });
  }
  return (
    <section className="orion-panel p-4" aria-labelledby="open-invites">
      <h2 id="open-invites" className="text-sm font-semibold text-foreground">Waiting to join</h2>
      <ul className="mt-2 divide-y divide-border">
        {invites.map((invite) => (
          <li key={invite.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5">
            <div className="min-w-0 flex-1 basis-48">
              <p className="truncate text-sm text-foreground">{invite.email}</p>
              <p className="text-xs text-muted-foreground">
                {invite.expired ? <span className="text-destructive">Link expired</span> : `Link works until ${day(invite.expires_at)}`}
                {invite.invited_by ? ` · invited by ${invite.invited_by}` : ""}{invite.manager_name ? ` · will report to ${invite.manager_name}` : ""}
              </p>
            </div>
            <LevelBadge level={invite.level} />
            {invite.can_manage ? (
              <div className="flex">
                <button type="button" className={iconButton} aria-label={`New link for ${invite.email}`} title="New link" disabled={renew.isPending}
                  onClick={() => renew.mutate(invite.id, { onSuccess: onLink, onError: (error) => toast.error(friendlyError(error)) })}>
                  <RefreshCw className="h-3.5 w-3.5" />
                </button>
                <button type="button" className={iconButton} aria-label={`Cancel invitation for ${invite.email}`} title="Cancel invitation" onClick={() => onRevoke(invite)}>
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

export function PeopleSection({ level, grantable }: { level: number; grantable: LevelOption[] }) {
  const peopleQuery = usePeopleAccess();
  const invites = useInvites();
  const { setActive, remove } = useAccessMutations();
  const confirm = useConfirm();
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<PersonAccess | null>(null);
  const [items, setItems] = useState<PersonAccess | null>(null);
  const [inviting, setInviting] = useState(false);
  const [link, setLink] = useState<InviteWithLink | null>(null);
  const people = useMemo(() => peopleQuery.data ?? [], [peopleQuery.data]);
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? people.filter((p) => `${p.name} ${p.email} ${p.level_name} ${p.manager_name ?? ""}`.toLowerCase().includes(q)) : people;
  }, [people, query]);

  async function toggle(person: PersonAccess) {
    const ok = !person.is_active || (await confirm({
      title: `Deactivate ${person.name}?`,
      description: "They are signed out everywhere and can't get back in until you reactivate them. Their work stays.",
      confirmLabel: "Deactivate",
    }));
    if (!ok) return;
    setActive.mutate(
      { id: person.id, active: !person.is_active },
      {
        onSuccess: () => toast.success(person.is_active ? `${person.name} is deactivated` : `${person.name} is active again`),
        onError: (error) => toast.error(friendlyError(error)),
      },
    );
  }

  async function removeForGood(person: PersonAccess) {
    const tasks = person.open_tasks
      ? ` Their ${person.open_tasks} open ${person.open_tasks === 1 ? "task becomes" : "tasks become"} unassigned.`
      : "";
    const ok = await confirm({
      title: `Remove ${person.name} from the company?`,
      description: `This can't be undone. Their account, team memberships and access are deleted, and they are signed out everywhere.${tasks} Work they did for the company stays, and they get a goodbye email. To block them for a while instead, use Deactivate.`,
      confirmLabel: "Remove for good",
    });
    if (!ok) return;
    remove.mutate(person.id, {
      onSuccess: (done) =>
        toast.success(
          done.unassigned_tasks
            ? `${done.name} is removed. ${done.unassigned_tasks} open ${done.unassigned_tasks === 1 ? "task needs" : "tasks need"} a new owner.`
            : `${done.name} is removed from the company`,
        ),
      onError: (error) => toast.error(friendlyError(error)),
    });
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <label className="orion-glass-control flex h-9 min-w-0 flex-1 items-center gap-2 rounded-lg px-3 sm:max-w-md">
          <Search className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search by name, level or manager" aria-label="Search people" className="min-w-0 flex-1 bg-transparent text-xs text-foreground outline-none" />
        </label>
        <button type="button" onClick={() => setInviting(true)} className="orion-add-widget ml-auto flex h-9 items-center gap-2 rounded-lg px-4 text-xs font-semibold">
          <UserPlus className="h-3.5 w-3.5" /> Invite
        </button>
      </div>

      <OpenInvites invites={invites.data ?? []} onLink={setLink} />

      {peopleQuery.isLoading ? (
        <div className="orion-panel h-56 animate-pulse" aria-busy="true" />
      ) : peopleQuery.isError ? (
        <div role="alert" className="orion-panel p-4 text-center text-xs text-muted-foreground">
          {friendlyError(peopleQuery.error)}
          <button type="button" onClick={() => peopleQuery.refetch()} className="ml-2 text-primary">Try again</button>
        </div>
      ) : shown.length === 0 ? (
        <EmptyState icon={Search} title="Nobody matches" description="Try another name, or clear the search." action={{ label: "Clear search", onClick: () => setQuery("") }} />
      ) : (
        <ul className="orion-panel divide-y divide-border px-4" aria-label="People">
          {shown.map((person) => (
            <li key={person.id} className={cn("flex flex-wrap items-center gap-x-3 gap-y-2 py-3", !person.is_active && "opacity-60")}>
              <Avatar className="h-8 w-8"><AvatarFallback className="text-xs">{getInitials(person.name)}</AvatarFallback></Avatar>
              <div className="min-w-0 flex-1 basis-40">
                <p className="truncate text-sm font-medium text-foreground">
                  {person.name}{person.is_you ? <span className="font-normal text-muted-foreground"> (you)</span> : null}
                </p>
                <p className="truncate text-xs text-muted-foreground">{person.email}</p>
              </div>
              <p className="basis-36 text-xs text-muted-foreground max-md:hidden">{person.manager_name ? `Reports to ${person.manager_name}` : person.level >= ADMIN ? "" : "Reports to nobody yet"}</p>
              <p className="basis-32 text-xs text-muted-foreground tabular-nums max-md:hidden">
                {person.open_tasks} open{person.overdue_tasks ? <span className="text-destructive"> · {person.overdue_tasks} late</span> : null}
              </p>
              <div className="flex w-24 justify-start"><LevelBadge level={person.level} /></div>
              <div className="flex w-32 justify-end">
                {person.can_manage ? (
                  <>
                    {level >= ADMIN && person.level < ADMIN ? (
                      <button type="button" className={iconButton} aria-label={`What ${person.name} can use`} title="Access list: Data Belt, GitHub, automations…" onClick={() => setItems(person)}><KeyRound className="h-3.5 w-3.5" /></button>
                    ) : null}
                    <button type="button" className={iconButton} aria-label={`Change access for ${person.name}`} title="Change level and manager" onClick={() => setEditing(person)}><Pencil className="h-3.5 w-3.5" /></button>
                    {person.is_you || person.account_holder ? null : (
                      <button type="button" className={iconButton} disabled={setActive.isPending} onClick={() => toggle(person)}
                        aria-label={`${person.is_active ? "Deactivate" : "Reactivate"} ${person.name}`} title={person.is_active ? "Deactivate" : "Reactivate"}>
                        {person.is_active ? <UserX className="h-3.5 w-3.5" /> : <UserCheck className="h-3.5 w-3.5" />}
                      </button>
                    )}
                    {level >= ADMIN && !person.is_you && !person.account_holder ? (
                      <button type="button" className={cn(iconButton, "hover:text-destructive")} disabled={remove.isPending} onClick={() => removeForGood(person)}
                        aria-label={`Remove ${person.name} from the company`} title="Remove from the company for good">
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    ) : null}
                  </>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}

      {inviting ? <InviteDialog options={grantable} people={people} asManager={level === MANAGER} onClose={() => setInviting(false)} onReady={(made) => { setInviting(false); setLink(made); }} /> : null}
      {editing ? <EditDialog person={editing} options={grantable} people={people} onClose={() => setEditing(null)} /> : null}
      {items ? <PersonAccessDialog person={items} onClose={() => setItems(null)} /> : null}
      {link ? <LinkReady invite={link} onClose={() => setLink(null)} /> : null}
    </div>
  );
}
