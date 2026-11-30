import { useCallback, useState, type FormEvent } from "react";
import { ChevronLeft, ChevronRight, Crown, UserMinus, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { CopyButton } from "@/components/patterns/Primitives";
import { confirm } from "@/lib/confirm";
import { CircleCheck } from "lucide-react";
import { ErrorState, LoadingState } from "../../components/PageState";
import { errorMessage } from "../../lib/errors";
import type { Project, Role } from "../../lib/contracts";
import { ROLE_VARIANT } from "../dashboard/DashboardPage";
import { allowedRoles, projects } from "./api";
import { FormError, fieldClass } from "./ProjectForm";
import { useResource } from "./useResource";
import { useAuth } from "../auth/useAuth";

export function Members({ project, transferred }: { project: Project; transferred: () => void }) {
  const { id, role } = project;
  const { user } = useAuth();
  const roles = allowedRoles(role);
  const [cursors, setCursors] = useState<(string | undefined)[]>([undefined]);
  const cursor = cursors.at(-1);
  const page = useResource(useCallback(() => projects.members(id, cursor), [id, cursor]));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  async function change(work: () => Promise<unknown>, success: string) {
    if (busy) return;
    setBusy(true); setError(""); setMessage("");
    try { await work(); setMessage(success); setCursors([undefined]); page.reload(); }
    catch (cause) { setError(errorMessage(cause)); }
    finally { setBusy(false); }
  }
  function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    void change(async () => {
      await projects.add(id, String(fields.get("user_id")).trim(), fields.get("role") as Role);
      form.reset();
    }, "Member added.");
  }
  const items = page.data?.items;
  return <div className="space-y-5">
    {roles.length > 0 && <Card title="Add a member" description="Ask a registered user for their account ID (in their account menu). Access starts immediately.">
      <form className="grid items-end gap-3 sm:grid-cols-[minmax(0,1fr)_10rem_auto]" onSubmit={add}>
        <label className={fieldClass}>User ID<Input required name="user_id" placeholder="Account UUID" className="font-mono" autoComplete="off" spellCheck={false}
          pattern="[a-fA-F0-9]{8}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{12}"/></label>
        <label className={fieldClass}>Role<Select name="role">{roles.map(r => <option key={r}>{r}</option>)}</Select></label>
        <Button type="submit" disabled={busy}><UserPlus aria-hidden/>Add member</Button></form></Card>}
    {error && <FormError>{error}</FormError>}
    {message && <p role="status" className="flex items-center gap-2 rounded-md border border-success/30 bg-success-soft px-3 py-2 text-body text-success">
      <CircleCheck className="size-4 shrink-0" aria-hidden/>{message}</p>}
    <Card title="Project members" description="Owners manage everyone; administrators manage members and viewers.">
      {page.error ? <ErrorState title="Members unavailable" description={page.error} onRetry={page.reload}/> :
        !items ? <LoadingState title="Loading members"/> :
        <Table density="comfortable">
          <TableCaption className="sr-only">Project members and their roles</TableCaption>
          <TableHeader><TableRow><TableHead>Member</TableHead><TableHead>Role</TableHead><TableHead className="text-right">Actions</TableHead></TableRow></TableHeader>
          <TableBody>{items.map(m => <TableRow key={m.user_id}>
            <TableCell className="py-2.5">
              <div className="flex min-w-0 items-center gap-1.5">
                <span className="uuid mt-0 min-w-0 break-all">{m.user_id}</span>
                <CopyButton value={m.user_id} label="Copy user ID"/>
                {m.user_id === user?.id && <Badge variant="highlight">You</Badge>}
              </div>
            </TableCell>
            <TableCell className="w-44">
              {roles.includes(m.role) ? <Select size="sm" aria-label={"Role for " + m.user_id} value={m.role} disabled={busy} onChange={e => {
                const next = e.target.value as Role;
                void change(() => projects.role(id, m.user_id, next), "Role updated.");
              }}>{roles.map(r => <option key={r}>{r}</option>)}</Select> :
                <Badge mono variant={ROLE_VARIANT[m.role]}>{m.role === "OWNER" && <Crown className="size-3" aria-hidden/>}{m.role}</Badge>}
            </TableCell>
            <TableCell className="text-right">
              <div className="flex flex-wrap justify-end gap-1.5">
                {role === "OWNER" && m.role !== "OWNER" && <Button size="sm" variant="secondary" disabled={busy} onClick={async () => {
                  if (await confirm({ title: "Transfer ownership?", description: "Transfer ownership to " + m.user_id +
                    "? You will become an administrator.", confirmLabel: "Transfer ownership" }))
                    void change(async () => { await projects.transfer(id, m.user_id); transferred(); }, "Ownership transferred.");
                }}><Crown aria-hidden/>Transfer ownership</Button>}
                {roles.includes(m.role) && <Button size="sm" variant="ghost" disabled={busy} onClick={async () => {
                  if (await confirm({ title: "Remove member?", description: "Remove this user from the project? They lose access immediately.",
                    confirmLabel: "Remove member", destructive: true })) void change(() => projects.remove(id, m.user_id), "Member removed.");
                }}><UserMinus aria-hidden/>Remove</Button>}
              </div>
            </TableCell>
          </TableRow>)}</TableBody>
        </Table>}
      {(cursors.length > 1 || page.data?.next_cursor) && <div className="mt-4 flex justify-end gap-2">
        {cursors.length > 1 && <Button variant="secondary" onClick={() => setCursors(c => c.slice(0, -1))}><ChevronLeft aria-hidden/>Previous members</Button>}
        {page.data?.next_cursor && <Button variant="secondary" onClick={() => setCursors([...cursors, page.data!.next_cursor!])}>More members<ChevronRight aria-hidden/></Button>}</div>}
    </Card>
  </div>;
}
