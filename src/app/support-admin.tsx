import { useCallback, useEffect, useState } from "react";
import { ScrollView, View } from "react-native";
import { ActionButton } from "@/components/ActionButton";
import { AuthField } from "@/components/AuthFields";
import { SurfacePage } from "@/components/SurfacePage";
import { Text } from "@/components/Themed";
import { useAppTheme } from "@/components/ThemeProvider";
import { isSupportAdmin } from "@/constants/SupportAdmin";
import { useAuth } from "@/src/providers/AuthProvider";
import { apiGet, apiPost } from "@/src/services/api";
import { refreshSession } from "@/src/services/auth";
import { userError } from "@/src/services/diagnostics";

type User = { subject: string; email: string | null; status: string; tickets: number; open: number; active: number; closed: number; restrictions: string[]; protected: boolean };
type Ticket = { id: string; category: string; message: string; status: string; created_at: string };
type Activity = { id: string; actor_subject: string; target_subject: string; action: string; created_at: string };
type DeleteStep = { user: User; sent?: boolean; grant?: string };

export default function SupportAdmin() {
  const { profile, session } = useAuth();
  const { styles: g } = useAppTheme();
  const allowed = isSupportAdmin(profile);
  // A session change unmounts the workspace and clears any loaded account data.
  return <SurfacePage>{allowed && session ? <AdminWorkspace key={profile?.sub} /> :
    <Text style={g.body}>Admin access required.</Text>}</SurfacePage>;
}

function AdminWorkspace() {
  const { session } = useAuth();
  const { styles: g, theme } = useAppTheme();
  const [users, setUsers] = useState<User[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [activity, setActivity] = useState<Activity[]>([]);
  const [ticketUser, setTicketUser] = useState<User>();
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [ticketNext, setTicketNext] = useState<string | null>(null);
  const [deletion, setDeletion] = useState<DeleteStep>();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  const token = useCallback(async () => {
    const current = session && await refreshSession(session);
    if (!current) throw new Error("Sign in again to continue.");
    return current.idToken;
  }, [session]);

  const loadUsers = useCallback(async (auth: string, cursor = "") => {
    const page = await apiGet<{ users: User[]; next: string | null }>(
      "/support-admin/users?cursor=" + encodeURIComponent(cursor), { token: auth },
    );
    setUsers(current => cursor ? [...current, ...page.users] : page.users);
    setNext(page.next);
  }, []);

  const loadActivity = useCallback(async (auth: string) => {
    const result = await apiGet<{ activity: Activity[] }>("/support-admin/activity", { token: auth });
    setActivity(result.activity);
  }, []);

  const run = useCallback(async (work: (auth: string) => Promise<void>) => {
    setBusy(true);
    setMessage("");
    try {
      await work(await token());
    } catch (error) {
      setMessage(userError(error, "Admin request failed. Try again."));
    } finally {
      setBusy(false);
    }
  }, [token]);

  const reload = useCallback(async (auth: string) => {
    await Promise.all([loadUsers(auth), loadActivity(auth)]);
  }, [loadUsers, loadActivity]);

  useEffect(() => {
    // Start the network refresh after the effect, and cancel a queued refresh on cleanup.
    const timer = setTimeout(() => { void run(reload); }, 0);
    return () => clearTimeout(timer);
  }, [run, reload]);

  const loadTickets = async (auth: string, user: User, before?: string) => {
    const result = await apiGet<{ tickets: Ticket[]; next: string | null }>(
      "/support-admin/tickets?subject=" + encodeURIComponent(user.subject) +
        (before ? "&before=" + encodeURIComponent(before) : ""), { token: auth },
    );
    setTicketUser(user);
    setTickets(previous => before ? [...previous, ...result.tickets] : result.tickets);
    setTicketNext(result.next);
  };

  return (
    <ScrollView contentContainerStyle={g.content} keyboardShouldPersistTaps="handled">
      <Text accessibilityRole="header" style={g.heading}>Admin page</Text>
      <ActionButton disabled={busy} onPress={() => void run(reload)}>Refresh</ActionButton>
      {!!message && <Text accessibilityLiveRegion="polite" style={g.body}>{message}</Text>}
      <Text accessibilityRole="header" style={g.sectionHeading}>Users</Text>
      <ScrollView horizontal keyboardShouldPersistTaps="handled">
        <View style={{ minWidth: 820 }}>
          <View style={[g.row, { padding: 8 }]}>
            <Text style={[g.label, { width: 250 }]}>Email and user ID</Text>
            <Text style={[g.label, { width: 140 }]}>Account access</Text>
            <Text style={[g.label, { width: 110 }]}>Tickets</Text>
            <Text style={g.label}>Actions</Text>
          </View>
          {users.map(user => (
            <View key={user.subject} style={[g.row, { padding: 8, borderTopWidth: 1, borderColor: theme.colors.border }]}>
              <View style={{ width: 250 }}>
                <Text style={g.body}>{user.email ?? "No email on record"}</Text>
                <Text selectable style={g.caption}>{user.subject}</Text>
              </View>
              <Text style={[g.body, { width: 140 }]}>{[user.status, ...user.restrictions].join(" · ")}</Text>
              <View style={{ width: 110 }}>
                <ActionButton disabled={busy || !user.tickets}
                  onPress={() => void run(auth => loadTickets(auth, user))}>
                  {user.tickets ? `View (${user.tickets})` : "None"}
                </ActionButton>
                {user.tickets > 0 && <Text style={g.caption}>
                  {user.open} open · {user.active} active · {user.closed} closed
                </Text>}
              </View>
              {user.restrictions.length > 0 && <ActionButton disabled={busy} onPress={() => void run(async auth => {
                await apiPost("/support-admin/clear-restriction", { subject: user.subject }, { token: auth });
                await reload(auth);
                setMessage("Restriction cleared.");
              })}>Clear restriction</ActionButton>}
              <ActionButton variant="danger" disabled={busy || user.protected || user.status !== "active"}
                onPress={() => { setDeletion({ user }); setCode(""); }}>
                Delete user account
              </ActionButton>
            </View>
          ))}
        </View>
      </ScrollView>
      {next && <ActionButton disabled={busy} onPress={() => void run(auth => loadUsers(auth, next))}>More users</ActionButton>}
      {deletion && <View style={g.stack}>
        <Text accessibilityRole="header" style={g.sectionHeading}>Delete {deletion.user.email ?? deletion.user.subject}?</Text>
        <Text style={g.body}>This starts permanent account deletion. Confirm the user’s request before continuing.</Text>
        {!deletion.grant && <ActionButton disabled={busy} onPress={() => void run(async auth => {
          await apiPost("/support-admin/delete-code", { subject: deletion.user.subject }, { token: auth });
          setCode("");
          setDeletion({ user: deletion.user, sent: true });
        })}>{deletion.sent ? "Resend verification code" : "Send verification code"}</ActionButton>}
        {deletion.sent && !deletion.grant && <>
          <AuthField label="Verification code" value={code} onChange={setCode} code disabled={busy} />
          <ActionButton disabled={busy || !/^\d{8}$/.test(code.trim())} onPress={() => void run(async auth => {
            const { grant } = await apiPost<{ grant: string }>("/support-admin/delete-verify",
              { subject: deletion.user.subject, code: code.trim() }, { token: auth });
            setDeletion({ ...deletion, grant });
            setCode("");
          })}>Verify code</ActionButton>
        </>}
        {deletion.grant && <ActionButton variant="danger" disabled={busy} onPress={() => void run(async auth => {
          const result = await apiPost<{ deleted: boolean; pending: boolean }>("/support-admin/delete-user",
            { subject: deletion.user.subject, grant: deletion.grant }, { token: auth });
          setDeletion(undefined);
          setTicketUser(undefined);
          setTickets([]);
          await reload(auth);
          setMessage(result.deleted ? "Account deleted." : "Account disabled. Deletion is processing.");
        })}>Confirm permanent deletion</ActionButton>}
        <ActionButton variant="quiet" disabled={busy} onPress={() => { setDeletion(undefined); setCode(""); }}>Cancel</ActionButton>
      </View>}
      {ticketUser && <View style={g.stack}>
        <Text accessibilityRole="header" style={g.sectionHeading}>Tickets for {ticketUser.email ?? ticketUser.subject}</Text>
        {tickets.map(ticket => <View key={ticket.id} style={g.stack}>
          <Text style={g.label}>{ticket.category} · {ticket.status}</Text>
          <Text style={g.caption}>{new Date(ticket.created_at).toLocaleString()}</Text>
          <Text selectable style={g.body}>{ticket.message}</Text>
          <View style={[g.row, { flexWrap: "wrap" }]}>
            {["open", "active", "closed"].map(status =>
              <ActionButton key={status} disabled={busy || status === ticket.status} onPress={() => void run(async auth => {
                await apiPost("/support-admin/ticket-status",
                  { subject: ticketUser.subject, ticket: ticket.id, status }, { token: auth });
                setTickets(current => current.map(item => item.id === ticket.id ? { ...item, status } : item));
                await loadActivity(auth);
              })}>Mark {status}</ActionButton>
            )}
          </View>
        </View>)}
        {ticketNext && <ActionButton disabled={busy} onPress={() => void run(auth => loadTickets(auth, ticketUser, ticketNext))}>More tickets</ActionButton>}
      </View>}
      <Text accessibilityRole="header" style={g.sectionHeading}>Admin activity</Text>
      {activity.map(entry => <View key={entry.id} style={g.stack}>
        <Text style={g.label}>{entry.action.replaceAll("-", " ")} · {new Date(entry.created_at).toLocaleString()}</Text>
        <Text selectable style={g.caption}>User {entry.target_subject} · Admin {entry.actor_subject}</Text>
      </View>)}
    </ScrollView>
  );
}
