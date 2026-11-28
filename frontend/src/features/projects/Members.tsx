import { useCallback, useState, type FormEvent } from "react";
import { Button } from "../../components/Button";
import { Card } from "../../components/Card";
import { Input } from "../../components/Input";
import { ErrorState, LoadingState } from "../../components/PageState";
import { errorMessage } from "../../lib/errors";
import type { Project, Role } from "../../lib/contracts";
import { allowedRoles, projects } from "./api";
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
  return <div className="space-y-5">
    {roles.length > 0 && <Card title="Add a member" description="Ask a registered user for their account ID. Access starts immediately.">
      <form className="member-form" onSubmit={add}><label>User ID<Input required name="user_id" placeholder="Account UUID"
        pattern="[a-fA-F0-9]{8}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{12}"/></label>
        <label>Role<select name="role">{roles.map(r => <option key={r}>{r}</option>)}</select></label>
        <Button type="submit" disabled={busy}>Add member</Button></form></Card>}
    {error && <p role="alert">{error}</p>}{message && <p role="status">{message}</p>}
    <Card title="Project members">{page.error ? <ErrorState title="Members unavailable" description={page.error} onRetry={page.reload}/> :
      !page.data ? <LoadingState title="Loading members"/> :
      <ul>{page.data.items.map(m => <li className="member-row" key={m.user_id}>
        <div><span className="badge">{m.role}</span>{m.user_id === user?.id && <small> You</small>}<p className="uuid">{m.user_id}</p></div>
        <div className="actions">{roles.includes(m.role) && <>
          <select aria-label={"Role for " + m.user_id} value={m.role} disabled={busy} onChange={e => {
            const next = e.target.value as Role;
            void change(() => projects.role(id, m.user_id, next), "Role updated.");
          }}>{roles.map(r => <option key={r}>{r}</option>)}</select>
          <Button variant="ghost" disabled={busy} onClick={() => {
            if (window.confirm("Remove this user from the project?")) void change(() => projects.remove(id, m.user_id), "Member removed.");
          }}>Remove</Button></>}
          {role === "OWNER" && m.role !== "OWNER" && <Button variant="secondary" disabled={busy} onClick={() => {
            if (window.confirm("Transfer ownership to " + m.user_id + "? You will become an administrator."))
              void change(async () => { await projects.transfer(id, m.user_id); transferred(); }, "Ownership transferred.");
          }}>Transfer ownership</Button>}</div>
      </li>)}</ul>}
      <div className="actions">{cursors.length > 1 && <Button variant="secondary" onClick={() => setCursors(c => c.slice(0,-1))}>Previous members</Button>}
        {page.data?.next_cursor && <Button variant="secondary" onClick={() => setCursors([...cursors, page.data!.next_cursor!])}>More members</Button>}</div>
    </Card>
  </div>;
}
