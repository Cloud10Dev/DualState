import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import type { Session, User } from "@supabase/supabase-js";
import {
  Activity, ArrowRight, BadgeCheck, Bell, Building2, Check, CheckCircle2,
  ChevronDown, ChevronRight, Clock3, Copy, CreditCard, ExternalLink, FileText, FolderKanban,
  Home, Layers3, Link2, LoaderCircle, LogOut, Mail, Menu, Plus,
  Search, Settings, Shield, ShieldCheck, Sparkles, Users, WandSparkles, X
} from "lucide-react";
import { supabase } from "./lib/supabase";
import { CollaborationApp } from "./CollaborationApp";
import { AiStudio } from "./AiStudio";

type Page = "home" | "teams" | "activity" | "profile" | "settings" | "studio" | "repositories";
type Profile = {
  id: string;
  username: string | null;
  full_name: string;
  headline: string;
  bio: string;
  avatar_url: string | null;
  github_username: string | null;
};
type Team = {
  id: string;
  name: string;
  slug: string;
  description: string;
  created_at: string;
  joinedAt: string;
  role: "owner" | "admin" | "member";
  memberCount: number;
};
type Member = {
  user_id: string;
  role: "owner" | "admin" | "member";
  joined_at: string;
  profile: Profile | null;
};
type Invite = {
  id: string;
  email: string | null;
  role: "admin" | "member";
  expires_at: string;
  created_at: string;
};
type ToastMessage = { text: string; tone?: "success" | "warning" };

function messageOf(error: unknown) {
  if (error instanceof Error) return error.message;
  return "Something went wrong. Please try again.";
}
function initials(value: string) {
  return value.trim().split(/\s+/).slice(0, 2).map((part) => part[0] ?? "").join("").toUpperCase() || "D";
}
function nameFor(user: User, profile?: Profile | null) {
  return profile?.full_name || user.user_metadata?.full_name || user.user_metadata?.name || user.user_metadata?.user_name || "Your profile";
}
function avatarFor(user: User, profile?: Profile | null) {
  return profile?.avatar_url || user.user_metadata?.avatar_url || user.user_metadata?.picture || "";
}
function authProviderName(user: User) {
  const provider = user.app_metadata?.provider;
  return provider === "github" ? "GitHub" : provider === "google" ? "Google" : "Email";
}
function dateShort(value: string) {
  return new Date(value).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}
function makeSlug(value: string) {
  return value.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);
}
async function hashInvite(code: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(code));
  return Array.from(new Uint8Array(digest)).map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function Logo({ compact = false }: { compact?: boolean }) {
  return <img className={"brand-logo" + (compact ? " compact" : "")} src="/brand/dualstate-logo-darkmode.svg" alt="DualState" />;
}

export default function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [page, setPage] = useState<Page>("studio");
  const [profile, setProfile] = useState<Profile | null>(null);
  const [teams, setTeams] = useState<Team[]>([]);
  const [selectedTeamId, setSelectedTeamId] = useState<string | null>(null);
  const [workspaceLoading, setWorkspaceLoading] = useState(false);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const inviteCode = useMemo(() => new URLSearchParams(window.location.search).get("invite"), []);
  const attemptedInvite = useRef<string | null>(null);

  const notify = useCallback((text: string, tone: "success" | "warning" = "success") => {
    setToast({ text, tone });
    window.setTimeout(() => setToast(null), 4200);
  }, []);

  useEffect(() => {
    if (!supabase) {
      setAuthLoading(false);
      return;
    }
    void supabase.auth.getSession().then(({ data }) => {
      if (data.session?.access_token) sessionStorage.setItem("dualstate-token", data.session.access_token);
      else sessionStorage.removeItem("dualstate-token");
      setSession(data.session);
      setAuthLoading(false);
    }).catch(() => setAuthLoading(false));
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (nextSession?.access_token) sessionStorage.setItem("dualstate-token", nextSession.access_token);
      else sessionStorage.removeItem("dualstate-token");
      if (event === "SIGNED_IN") setPage("studio");
      setSession(nextSession);
      setAuthLoading(false);
    });
    return () => subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (session?.access_token) sessionStorage.setItem("dualstate-token", session.access_token);
    else sessionStorage.removeItem("dualstate-token");
  }, [session?.access_token]);

  const loadWorkspace = useCallback(async () => {
    const user = session?.user;
    if (!supabase || !user) {
      setProfile(null);
      setTeams([]);
      return;
    }
    setWorkspaceLoading(true);
    const [profileResult, membershipResult] = await Promise.all([
      supabase.from("profiles").select("*").eq("id", user.id).maybeSingle(),
      supabase.from("team_members").select("team_id, role, joined_at, team:teams(id, name, slug, description, created_at)").eq("user_id", user.id),
    ]);
    if (profileResult.error) notify("Your team data could not be loaded. Check your Supabase setup.", "warning");
    const profileValue = profileResult.data as Profile | null;
    setProfile(profileValue);
    if (membershipResult.error) {
      notify("Teams could not be loaded. Check that the Supabase migration has been applied.", "warning");
      setTeams([]);
      setWorkspaceLoading(false);
      return;
    }

    type MembershipRow = { team_id: string; role: Team["role"]; joined_at: string; team: Omit<Team, "role" | "memberCount" | "joinedAt"> | Omit<Team, "role" | "memberCount" | "joinedAt">[] | null };
    const rows = (membershipResult.data ?? []) as unknown as MembershipRow[];
    const normalized = rows.flatMap((row) => {
      const team = Array.isArray(row.team) ? row.team[0] : row.team;
      return team ? [{ ...team, role: row.role, joinedAt: row.joined_at }] : [];
    });
    let countRows: { team_id: string }[] = [];
    if (normalized.length) {
      const countsResult = await supabase.from("team_members").select("team_id").in("team_id", normalized.map((team) => team.id));
      countRows = (countsResult.data ?? []) as { team_id: string }[];
    }
    const hydrated = normalized.map((team) => ({
      ...team,
      memberCount: Math.max(1, countRows.filter((item) => item.team_id === team.id).length),
    }));
    setTeams(hydrated);
    setSelectedTeamId((current) => hydrated.some((team) => team.id === current) ? current : hydrated[0]?.id ?? null);
    setWorkspaceLoading(false);
  }, [session?.user, notify]);

  useEffect(() => { void loadWorkspace(); }, [loadWorkspace]);

  useEffect(() => {
    if (!supabase || !session?.user || !inviteCode || attemptedInvite.current === inviteCode) return;
    attemptedInvite.current = inviteCode;
    void (async () => {
      try {
        const tokenHash = await hashInvite(inviteCode);
        const { data, error } = await supabase.rpc("accept_team_invite", { invite_token_hash: tokenHash });
        if (error) throw error;
        setSelectedTeamId(data as string);
        setPage("teams");
        window.history.replaceState({}, "", window.location.pathname);
        notify("You joined the team. Welcome in!");
        await loadWorkspace();
      } catch (error) {
        notify(messageOf(error), "warning");
      }
    })();
  }, [session?.user, inviteCode, loadWorkspace, notify]);

  const startWithOAuth = useCallback(async (provider: "github" | "google") => {
    if (!supabase) {
      notify("Connect the Supabase URL and publishable key to turn on sign-in.", "warning");
      return;
    }
    const nextUrl = window.location.origin + (inviteCode ? "/?invite=" + encodeURIComponent(inviteCode) : "/");
    const { error } = await supabase.auth.signInWithOAuth({
      provider,
      options: { redirectTo: nextUrl, ...(provider === "github" ? { scopes: "read:user user:email" } : {}) },
    });
    if (error) notify(error.message, "warning");
  }, [inviteCode, notify]);

  const sendEmailLink = useCallback(async (email: string) => {
    if (!supabase) throw new Error("Connect the Supabase URL and publishable key to turn on sign-in.");
    const emailRedirectTo = window.location.origin + (inviteCode ? "/?invite=" + encodeURIComponent(inviteCode) : "/");
    const { error } = await supabase.auth.signInWithOtp({ email, options: { emailRedirectTo } });
    if (error) throw error;
  }, [inviteCode]);

  const signOut = useCallback(async () => {
    if (!supabase) return;
    const { error } = await supabase.auth.signOut();
    if (error) notify(error.message, "warning");
    else {
      const byokPrefix = session?.user.id ? "dualstate-byok-" + session.user.id + "-" : "";
      if (byokPrefix) for (const key of Object.keys(sessionStorage)) if (key.startsWith(byokPrefix)) sessionStorage.removeItem(key);
      setPage("home");
      notify("You’re signed out.");
    }
  }, [notify, session?.user.id]);

  if (authLoading) return <div className="loading-screen" aria-label="Loading DualState"><div className="loading-mark" /></div>;

  if (!session) {
    return <>
      <Landing onGitHub={() => void startWithOAuth("github")} onGoogle={() => void startWithOAuth("google")}
        onEmail={sendEmailLink} inviteMode={Boolean(inviteCode)} />
      {toast && <Toast toast={toast} />}
    </>;
  }

  return (
    <Workspace
      user={session.user}
      page={page}
      setPage={setPage}
      profile={profile}
      setProfile={setProfile}
      teams={teams}
      selectedTeamId={selectedTeamId}
      setSelectedTeamId={setSelectedTeamId}
      loading={workspaceLoading}
      refresh={loadWorkspace}
      notify={notify}
      signOut={signOut}
      mobileMenuOpen={mobileMenuOpen}
      setMobileMenuOpen={setMobileMenuOpen}
      toast={toast}
    />
  );
}

function Landing({ onGitHub, onGoogle, onEmail, inviteMode }: {
  onGitHub: () => void; onGoogle: () => void; onEmail: (email: string) => Promise<void>; inviteMode: boolean;
}) {
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [authOpen, setAuthOpen] = useState(false);
  const openAuth = () => setAuthOpen(true);
  const faqs = [
    ["What is DualState?", "A shared GitHub workspace where teammates work in parallel, see live file activity, compare changes, and review a combined preview before it lands."],
    ["How do I join a project?", "Open an invite and sign in with GitHub, Google, or an email link. Access is scoped to the team or project that invited you."],
    ["Which sign-in methods are available?", "Use GitHub, Google, or an email sign-in link. Connect a GitHub repository after you enter your workspace."],
    ["How are changes merged?", "Work happens in separate Git-backed states. DualState combines selected states into a candidate, checks for conflicts, and lets maintainers review the preview before approval."],
  ];
  return (
    <div className="site-shell" onPointerMove={(event) => {
      event.currentTarget.style.setProperty("--pointer-x", event.clientX + "px");
      event.currentTarget.style.setProperty("--pointer-y", event.clientY + "px");
    }}>
      <div className="site-content">
        <header className="topbar">
          <a className="brand-link" href="#top" aria-label="DualState home"><Logo /></a>
          <nav className="topnav" aria-label="Main navigation">
            <a href="#product">Product</a>
            <a href="#features">Features</a>
            <a href="#how-it-works">How it works</a>
            <a href="#pricing">Pricing</a>
            <a href="#faq">FAQ</a>
          </nav>
          <div className="topnav-actions">
            <button className="button ghost" onClick={openAuth}>Sign in</button>
            <button className="button primary small" onClick={openAuth}>{inviteMode ? "Accept invite" : "Get started"} <ArrowRight size={14} /></button>
            <a className="icon-button menu-toggle" href="#features" aria-label="Jump to features"><Menu size={17} /></a>
          </div>
        </header>

        <main id="top">
          <section className="hero">
            <div className="hero-copy">
              <div className="eyebrow"><span className="live-dot" /> Your AI, your repository, your team — together</div>
              <h1>{inviteMode ? <>Your teammates are<br /><span className="accent">building here.</span></> : <>Build together,<br /><span className="accent">ship with confidence.</span></>}</h1>
              <p>{inviteMode ? "Open your team invitation, meet your collaborators, and continue building in the shared workspace." : "Bring your own AI, open a GitHub repository, and build with your teammates in one shared room. Pip helps review changes before anything is sent back to GitHub."}</p>
              <div className="hero-actions">
                <button className="button primary large" onClick={openAuth}>{inviteMode ? "Join your team" : "Start building"} <ArrowRight size={16} /></button>
                <a className="button secondary large" href="#product">Explore the workspace <ArrowDownIcon /></a>
              </div>
              <div className="hero-note"><CheckCircle2 size={12} /> Bring your own AI · Shared team chats · Review before GitHub</div>
              <WorkspacePreview />
            </div>
            <div className="hero-arc" />
          </section>

          <section className="section" id="product">
            <div className="section-head">
              <span className="section-kicker">One room for people and AI</span>
              <h2>Your team can see the work as it happens.</h2>
              <p>Bring prompts, repository context, teammates, and review into one place. Keep your AI choices and API keys in your control.</p>
            </div>
            <div className="pain-points">
              <InfoCard icon={<Sparkles size={17} />} title="Choose your AI" text="Use OpenAI, Claude, OpenRouter, xAI, or Google with a key you bring yourself." />
              <InfoCard icon={<Users size={17} />} title="Build with your people" text="Create a personal space or invite a team. Shared chats keep prompts and answers visible to the people doing the work." />
              <InfoCard icon={<ShieldCheck size={17} />} title="Review before GitHub" text="Pip explains risks, helps prepare a focused fix, and keeps the final decision with your team." />
            </div>
          </section>

          <section className="section product-showcase">
            <div className="split-copy">
              <span className="section-kicker">Meet your AI building room</span>
              <h2>Keep the conversation close to the code.</h2>
              <p>Pick a model, select a repository file, and ask Pip for a review or a proposed update. Changes land in a workspace draft first, where your team can inspect them before publishing.</p>
              <div className="check-list">
                <span><Check size={14} /> Claude, OpenAI, OpenRouter, xAI, and Google models</span>
                <span><Check size={14} /> Team chats with repository and file context</span>
                <span><Check size={14} /> Pip reviews, change drafts, and GitHub publishing</span>
              </div>
            </div>
            <WorkspaceShowcase />
          </section>

          <section className="section" id="features">
            <div className="section-head">
              <span className="section-kicker">Built around the work you already do</span>
              <h2>From the first prompt to a reviewed change.</h2>
              <p>Keep code, people, AI help, and decisions connected from the first question to the final GitHub review.</p>
            </div>
            <div className="feature-grid">
              <FeatureCard icon={<Sparkles size={17} />} title="Bring your own model" text="Choose a model and keep your provider key in your browser session. Your teammates do not see your key." />
              <FeatureCard icon={<Users size={17} />} title="Personal or team spaces" text="Start solo, invite one partner, or make an organization with shared conversations and member roles." />
              <FeatureCard icon={<ShieldCheck size={17} />} title="A review queue before GitHub" text="Inspect workspace changes, compare work, run checks, and ask a maintainer before publishing." />
              <FeatureCard icon={<WandSparkles size={17} />} title="Pip helps with the hard parts" text="Get plain-language reviews, see a focused change draft, and choose whether it belongs in your workspace." />
            </div>
          </section>

          <section className="section" id="how-it-works">
            <div className="section-head">
              <span className="section-kicker">Easy to get started</span>
              <h2>Pick a project. Ask for help. Review together.</h2>
            </div>
            <div className="how-grid">
              <div className="how-card"><h3>1. Connect your tools</h3><p>Sign in, add a model key, and import the repository you want to work on.</p></div>
              <div className="how-card"><h3>2. Build in one room</h3><p>Chat with your AI, share a team conversation, and keep prompts close to the file you are changing.</p></div>
              <div className="how-card"><h3>3. Review before publishing</h3><p>Ask Pip to inspect the draft, compare parallel changes, and publish only after your team is ready.</p></div>
            </div>
          </section>

          <section className="section" id="pricing">
            <div className="section-head">
              <span className="section-kicker">Plans for every kind of team</span>
              <h2>Start small. Bring your people when you’re ready.</h2>
              <p>Use your own AI provider account. Paid plans and checkout are not enabled in this preview, so nothing here will charge you.</p>
            </div>
            <div className="pricing-grid">
              <PriceCard name="Solo" price="Preview" detail="A comfortable space to build on your own" points={["Private AI chats", "Bring your own model key", "Repository workspace and Pip"]} onChoose={openAuth} />
              <PriceCard name="Duo" price="Coming soon" detail="For two people building side by side" points={["Shared chats and prompts", "Team invitations", "Review changes together"]} featured onChoose={openAuth} />
              <PriceCard name="Teams" price="Coming soon" detail="For a group with shared projects" points={["Team roles and member profiles", "Shared repository workflows", "Review and publishing controls"]} onChoose={openAuth} />
            </div>
            <p className="price-footnote"><Shield size={12} /> No card is charged in this preview. Team plans are not connected to checkout yet.</p>
          </section>

          <section className="section" id="faq">
            <div className="faq-grid">
              <div className="faq-heading">
                <span className="section-kicker">Clear answers</span>
                <h2>Good questions.<br />Straight answers.</h2>
                <p>New to DualState? Here are the details people usually want to know first.</p>
              </div>
              <div className="faq-list">
                {faqs.map(([question, answer], index) => (
                  <div className="faq-item" key={question}>
                    <button className="faq-question" aria-expanded={openFaq === index} onClick={() => setOpenFaq(openFaq === index ? null : index)}>
                      {question}<ChevronDown size={15} />
                    </button>
                    {openFaq === index && <p className="faq-answer">{answer}</p>}
                  </div>
                ))}
              </div>
            </div>
          </section>

          <section className="section">
            <div className="cta-band">
              <div><h2>Make room for good work.</h2><p>Set up your team and make the next introduction easy.</p></div>
              <button className="button primary" onClick={openAuth}>Get started <ArrowRight size={15} /></button>
            </div>
          </section>
        </main>

        <footer className="site-footer">
          <a className="brand-link" href="#top"><Logo compact /></a>
          <span>© {new Date().getFullYear()} DualState. Built for better teamwork.</span>
          <div className="footer-links"><a href="#features">Features</a><a href="#pricing">Pricing</a><a href="#faq">Help</a></div>
        </footer>
      </div>
      {authOpen && <AuthDialog inviteMode={inviteMode} onClose={() => setAuthOpen(false)} onGitHub={onGitHub} onGoogle={onGoogle} onEmail={onEmail} />}
    </div>
  );
}

function AuthDialog({ inviteMode, onClose, onGitHub, onGoogle, onEmail }: {
  inviteMode: boolean; onClose: () => void; onGitHub: () => void; onGoogle: () => void; onEmail: (email: string) => Promise<void>;
}) {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setBusy(true); setMessage(""); setError("");
    try { await onEmail(email.trim()); setMessage("Check your inbox for a sign-in link. Keep this tab open while it arrives."); }
    catch (issue) { setError(messageOf(issue)); }
    finally { setBusy(false); }
  };
  return <div className="auth-overlay" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="auth-dialog" role="dialog" aria-modal="true" aria-labelledby="auth-title">
      <button className="auth-close" onClick={onClose} aria-label="Close sign in"><X size={17} /></button>
      <Logo compact />
      <span className="section-kicker">Your shared AI workspace</span>
      <h2 id="auth-title">{inviteMode ? "Join your team" : "Pick up where good ideas start."}</h2>
      <p>Sign in to open your chats, repositories, and team spaces.</p>
      <div className="auth-providers">
        <button className="auth-provider" onClick={onGitHub}><GithubIcon size={17} /> Continue with GitHub</button>
        <button className="auth-provider" onClick={onGoogle}><GoogleIcon /> Continue with Google</button>
      </div>
      <div className="auth-divider"><span>or use email</span></div>
      <form className="auth-email-form" onSubmit={(event) => void submit(event)}>
        <label htmlFor="auth-email">Email address</label>
        <input id="auth-email" type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" />
        <button className="button primary full" disabled={busy}>{busy ? <LoaderCircle size={15} className="spin" /> : <Mail size={15} />}{busy ? "Sending link…" : "Email me a sign-in link"}</button>
      </form>
      {message && <div className="auth-feedback success" role="status">{message}</div>}
      {error && <div className="auth-feedback error" role="alert">{error}</div>}
      <small className="auth-fineprint">By continuing, you agree to keep your organization’s repository access private.</small>
    </section>
  </div>;
}

function GoogleIcon() {
  return <svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" d="M21.35 12.22c0-.72-.06-1.42-.18-2.09H12v3.96h5.24a4.49 4.49 0 0 1-1.95 2.95v2.42h3.15c1.84-1.7 2.91-4.2 2.91-7.24Z"/><path fill="#34A853" d="M12 21.75c2.64 0 4.86-.88 6.48-2.39l-3.15-2.42c-.88.59-2 .95-3.33.95-2.55 0-4.71-1.72-5.48-4.04H3.27v2.5A9.78 9.78 0 0 0 12 21.75Z"/><path fill="#FBBC05" d="M6.52 13.85a5.88 5.88 0 0 1 0-3.7v-2.5H3.27a9.75 9.75 0 0 0 0 8.7l3.25-2.5Z"/><path fill="#EA4335" d="M12 6.12c1.44 0 2.73.5 3.75 1.48l2.81-2.8C16.85 3.23 14.63 2.25 12 2.25a9.78 9.78 0 0 0-8.73 5.4l3.25 2.5C7.29 7.84 9.45 6.12 12 6.12Z"/></svg>;
}

function ArrowDownIcon() {
  return <ChevronDown size={14} className="rotate-minus-90" />;
}
function WorkspacePreview() {
  return (
    <div className="hero-preview" aria-hidden="true">
      <div className="preview-top"><div className="preview-dots"><i /><i /><i /></div><span>Cloud10Dev / DualState</span><span className="preview-online">● 3 online</span></div>
      <div className="preview-workspace">
        <div className="preview-sidebar"><span className="selected">Project overview</span><span>Live workspace</span><span>Code studio</span><span>Integration review</span></div>
        <div className="preview-main">
          <div className="preview-heading"><div><strong>One repo. Three people.</strong><br /><small>Two states are ready to combine.</small></div><small>LIVE · 09:41</small></div>
          <div className="preview-cards">
            <div className="preview-card"><b>src/App.tsx</b><small>Maya is editing · 2 min</small><div className="preview-state" /></div>
            <div className="preview-card"><b>Pip found overlap</b><small>Two states touch 1 file</small><div className="preview-state" style={{ background: "linear-gradient(90deg, #e7bc74 0%, #e7bc74 34%, #303a39 34%)" }} /></div>
            <div className="preview-card"><b>Integration preview</b><small>Checks ready to review</small><div className="preview-state" style={{ background: "linear-gradient(90deg, #4bda62 0%, #4bda62 83%, #303a39 83%)" }} /></div>
          </div>
        </div>
      </div>
    </div>
  );
}
function WorkspaceShowcase() {
  return (
    <div className="showcase-board" aria-hidden="true">
      <div className="board-head"><div><b>dualstate / web</b><br /><small>Repository activity · just now</small></div><span className="state-tag">3 collaborators live</span></div>
      <div className="state-list">
        <div className="state-row"><span className="state-icon"><FileText size={13} /></span><span className="state-copy"><b>src/components/Editor.tsx</b><small>Alex · Shared draft · typing now</small></span><span className="state-tag">editing</span></div>
        <div className="state-row"><span className="state-icon"><GithubIcon size={13} /></span><span className="state-copy"><b>feature/pip-notices</b><small>Sam · 4 files changed · 6 min ago</small></span><span className="state-tag">ready</span></div>
        <div className="state-row"><span className="state-icon"><Sparkles size={13} /></span><span className="state-copy"><b>Pip: shared export changed</b><small>Review the combined candidate before approval</small></span><span className="state-tag">review</span></div>
      </div>
      <div className="team-strip"><b>Parallel work, one clear review</b><div className="avatar-stack"><i>AL</i><i>JM</i><i>SK</i></div></div>
    </div>
  );
}
function InfoCard({ icon, title, text }: { icon: ReactNode; title: string; text: string }) {
  return <article className="pain-card"><div className="pain-icon">{icon}</div><h3>{title}</h3><p>{text}</p></article>;
}
function FeatureCard({ icon, title, text }: { icon: ReactNode; title: string; text: string }) {
  return <article className="feature-card"><div className="pain-icon">{icon}</div><h3>{title}</h3><p>{text}</p></article>;
}
function PriceCard({ name, price, suffix, detail, points, featured = false, onChoose }: {
  name: string; price: string; suffix?: string; detail: string; points: string[]; featured?: boolean; onChoose: () => void;
}) {
  return (
    <article className={"price-card" + (featured ? " featured" : "")}>
      <div className="price-name">{name}{featured && <span className="price-popular">MOST POPULAR</span>}</div>
      <div className="price-desc">{detail}</div>
      <div className="price-value">{price}{suffix && <small>{suffix}</small>}</div>
      <div className="price-detail">{name === "Scale" ? "Custom plan" : "Billed monthly"}</div>
      <ul className="price-points">{points.map((point) => <li key={point}><Check size={12} />{point}</li>)}</ul>
      <button className={"button " + (featured ? "primary" : "secondary") + " full"} onClick={onChoose}>{name === "Scale" ? "Talk to us" : "Choose " + name} <ArrowRight size={13} /></button>
    </article>
  );
}


function Toast({ toast }: { toast: ToastMessage }) {
  return <div className="toast" role="status"><CheckCircle2 size={15} />{toast.text}</div>;
}

function UserAvatar({ user, profile, className = "" }: { user: User; profile?: Profile | null; className?: string }) {
  const avatar = avatarFor(user, profile);
  return <span className={"user-avatar " + className}>{avatar ? <img src={avatar} alt="" /> : initials(nameFor(user, profile))}</span>;
}

function Workspace(props: {
  user: User; page: Page; setPage: (page: Page) => void; profile: Profile | null;
  setProfile: (profile: Profile | null) => void; teams: Team[]; selectedTeamId: string | null;
  setSelectedTeamId: (id: string | null) => void; loading: boolean; refresh: () => Promise<void>;
  notify: (text: string, tone?: "success" | "warning") => void; signOut: () => Promise<void>;
  mobileMenuOpen: boolean; setMobileMenuOpen: (open: boolean) => void; toast: ToastMessage | null;
}) {
  const {
    user, page, setPage, profile, setProfile, teams, selectedTeamId, setSelectedTeamId,
    loading, refresh, notify, signOut, mobileMenuOpen, setMobileMenuOpen, toast,
  } = props;
  const [createOpen, setCreateOpen] = useState(false);
  const [directoryQuery, setDirectoryQuery] = useState("");
  const selectedTeam = teams.find((team) => team.id === selectedTeamId) ?? null;
  const currentRole = selectedTeam?.role ?? null;
  const navigation: { id: Page; label: string; icon: ReactNode }[] = [
    { id: "studio", label: "AI builder", icon: <Sparkles size={15} /> },
    { id: "repositories", label: "Repositories", icon: <FolderKanban size={15} /> },
    { id: "home", label: "Home", icon: <Home size={15} /> },
    { id: "teams", label: "Teams & people", icon: <Users size={15} /> },
    { id: "activity", label: "Activity", icon: <Activity size={15} /> },
  ];

  if (page === "studio") return <AiStudio user={user} profile={profile} teams={teams} selectedTeamId={selectedTeamId}
    onSelectTeam={setSelectedTeamId} onOpenRepositories={() => setPage("repositories")} onOpenTeams={() => setPage("teams")}
    onOpenProfile={() => setPage("profile")} onOpenHome={() => setPage("home")} notify={notify} />;
  if (page === "repositories") return <CollaborationApp onExit={() => setPage("studio")} />;

  return (
    <div className="workspace-shell">
      <button className={"mobile-sidebar-scrim" + (mobileMenuOpen ? " visible" : "")} onClick={() => setMobileMenuOpen(false)} aria-label="Close menu" />
      <aside className={"workspace-sidebar" + (mobileMenuOpen ? " open" : "")}>
        <div className="sidebar-brand">
          <button className="brand-link" onClick={() => setPage("home")} aria-label="Go to home"><Logo compact /></button>
          <button className="icon-button mobile-sidebar-close" onClick={() => setMobileMenuOpen(false)} aria-label="Close navigation"><X size={15} /></button>
        </div>
        <button className="workspace-switcher" onClick={() => setPage("teams")}>
          <span className="switcher-leading">
            <span className="team-mark">{selectedTeam ? initials(selectedTeam.name) : "D"}</span>
            <span className="switcher-label"><b>{selectedTeam?.name ?? "Your workspace"}</b><small>{selectedTeam ? selectedTeam.memberCount + " people" : teams.length + " teams"}</small></span>
          </span>
          <ChevronDown size={14} />
        </button>
        <label className="sidebar-search"><Search size={13} /><input value={directoryQuery} placeholder="Search team members" onChange={(event) => {
          setDirectoryQuery(event.currentTarget.value);
          if (event.currentTarget.value) setPage("teams");
        }} /><kbd>⌘ K</kbd></label>
        <div className="sidebar-section-label">Workspace</div>
        <nav className="sidebar-nav" aria-label="Workspace navigation">
          {navigation.map((item) => (
            <button key={item.id} className={"nav-link" + (page === item.id ? " active" : "")} onClick={() => { setPage(item.id); setMobileMenuOpen(false); }}>
              {item.icon}{item.label}{item.id === "teams" && teams.length > 0 && <span className="nav-badge">{teams.length}</span>}
            </button>
          ))}
        </nav>
        <div className="sidebar-section-label" style={{ marginTop: 21 }}>Your account</div>
        <nav className="sidebar-nav" aria-label="Account navigation">
          <button className={"nav-link" + (page === "profile" ? " active" : "")} onClick={() => { setPage("profile"); setMobileMenuOpen(false); }}><UserIcon />My profile</button>
          <button className={"nav-link" + (page === "settings" ? " active" : "")} onClick={() => { setPage("settings"); setMobileMenuOpen(false); }}><Settings size={15} />Settings</button>
        </nav>
        <div className="sidebar-bottom">
          <div className="sidebar-divider" />
          <div className="sidebar-user">
            <UserAvatar user={user} profile={profile} />
            <span className="sidebar-user-copy"><b>{nameFor(user, profile)}</b><small>{profile?.headline || (profile?.github_username ? "@" + profile.github_username : "Connected account")}</small></span>
            <button className="icon-button" onClick={() => void signOut()} title="Sign out" aria-label="Sign out"><LogOut size={14} /></button>
          </div>
        </div>
      </aside>

      <main className="workspace-main">
        <header className="workspace-topbar">
          <div className="workspace-top-left">
            <button className="icon-button mobile-menu-button" onClick={() => setMobileMenuOpen(true)} aria-label="Open navigation"><Menu size={16} /></button>
            <span className="workspace-crumb">DualState <ChevronRight size={12} /> <strong>{pageLabel(page)}</strong></span>
          </div>
          <div className="workspace-top-right">
            <div className="top-search"><Search size={13} /><span>Search workspace</span><kbd>⌘ K</kbd></div>
            <button className="icon-button" aria-label="Notifications"><Bell size={15} /></button>
            <button className="user-avatar" onClick={() => setPage("profile")} aria-label="Open your profile">
              {avatarFor(user, profile) ? <img src={avatarFor(user, profile)} alt="" /> : initials(nameFor(user, profile))}
            </button>
          </div>
        </header>

        <div className="workspace-body">
          {loading && <div className="notice" style={{ marginBottom: 16 }}>Loading your workspace…</div>}
          {page === "home" && <HomePage user={user} profile={profile} teams={teams} onPage={setPage} onCreate={() => setCreateOpen(true)} />}
          {page === "teams" && (
            <TeamsPage
              user={user} teams={teams} team={selectedTeam} role={currentRole} profile={profile}
              onSelect={setSelectedTeamId} onCreate={() => setCreateOpen(true)} refresh={refresh} notify={notify} query={directoryQuery}
            />
          )}
          {page === "activity" && <ActivityPage teams={teams} />}
          {page === "profile" && <ProfilePage user={user} profile={profile} setProfile={setProfile} notify={notify} />}
          {page === "settings" && <SettingsPage user={user} profile={profile} teams={teams} signOut={signOut} onPage={setPage} />}
        </div>
      </main>

      {createOpen && <CreateTeamModal user={user} onClose={() => setCreateOpen(false)} onCreated={async (id) => {
        await refresh(); setSelectedTeamId(id); setPage("teams"); setCreateOpen(false); notify("Your team is ready. Invite your people when you’re ready.");
      }} />}
      {toast && <Toast toast={toast} />}
    </div>
  );
}

function GithubIcon({ size = 16, color }: { size?: number; color?: string }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill={color ?? "currentColor"} aria-hidden="true"><path d="M12 .9a11.1 11.1 0 0 0-3.51 21.63c.56.1.76-.24.76-.53v-2.04c-3.1.67-3.76-1.32-3.76-1.32-.5-1.28-1.24-1.62-1.24-1.62-1.01-.7.08-.69.08-.69 1.12.08 1.71 1.15 1.71 1.15.99 1.7 2.6 1.21 3.23.93.1-.72.39-1.21.7-1.49-2.48-.28-5.09-1.24-5.09-5.52 0-1.22.44-2.22 1.15-3-.12-.28-.5-1.43.11-2.98 0 0 .94-.3 3.05 1.14a10.6 10.6 0 0 1 5.55 0c2.11-1.44 3.05-1.14 3.05-1.14.61 1.55.23 2.7.11 2.98.72.78 1.15 1.78 1.15 3 0 4.29-2.61 5.24-5.1 5.51.4.35.76 1.03.76 2.08V22c0 .29.2.63.77.52A11.1 11.1 0 0 0 12 .9Z" /></svg>;
}
function UserIcon() {
  return <Users size={15} />;
}
function pageLabel(page: Page) {
  return ({
    studio: "AI builder",
    repositories: "Repositories",
    home: "Home",
    teams: "Teams & people",
    activity: "Activity",
    profile: "My profile",
    settings: "Settings",
  } satisfies Record<Page, string>)[page];
}

function HomePage({ user, profile, teams, onPage, onCreate }: {
  user: User; profile: Profile | null; teams: Team[]; onPage: (page: Page) => void; onCreate: () => void;
}) {
  const profileReady = Boolean(profile?.full_name && profile?.headline);
  const totalMembers = teams.reduce((sum, team) => sum + team.memberCount, 0);
  return (
    <>
      <div className="welcome-row">
        <div><h1>Good to see you, {nameFor(user, profile).split(" ")[0]}.</h1><p>Your people, teams, and next steps are all in one place.</p></div>
        <div className="welcome-actions">
          <button className="button secondary small" onClick={() => onPage("profile")}>Update profile</button>
          <button className="button secondary small" onClick={() => onPage("repositories")}>Open repositories <ArrowRight size={13} /></button>
          <button className="button secondary small" onClick={() => onPage("studio")}>Open AI builder <Sparkles size={13} /></button>
          <button className="button primary small" onClick={onCreate}><Plus size={14} /> New team</button>
        </div>
      </div>
      <div className="kpi-grid">
        <Kpi icon={<Building2 size={15} />} label="Your teams" value={String(teams.length)} note={teams.length ? "Ready when you are" : "Create your first team"} />
        <Kpi icon={<Users size={15} />} label="People across teams" value={String(totalMembers)} note="Including you" />
        <Kpi icon={<BadgeCheck size={15} />} label="Profile" value={profileReady ? "Ready" : "A quick update"} note={profileReady ? "Your teammates can find you" : "Add a role and short intro"} />
        <Kpi icon={<CreditCard size={15} />} label="Plan" value="Starter" note="No payment details needed" />
      </div>
      <div className="home-grid">
        <section className="panel">
          <div className="panel-heading"><div><h2>Your teams</h2><p>Switch into a team to see its people and invitations.</p></div><button className="button ghost small" onClick={() => onPage("teams")}>See all <ArrowRight size={13} /></button></div>
          <div className="panel-content">
            {teams.length ? (
              <div className="team-card-list">
                {teams.map((team) => (
                  <button className="team-card" key={team.id} onClick={() => onPage("teams")}>
                    <span className="team-mark">{initials(team.name)}</span>
                    <span className="team-card-copy"><strong>{team.name}</strong><small>{team.memberCount} {team.memberCount === 1 ? "person" : "people"} · {team.description || "A new space for your work"}</small></span>
                    <span className={"role-chip " + team.role}>{team.role === "owner" && <CrownIcon />}{team.role}</span>
                    <ChevronRight size={14} color="#738079" />
                  </button>
                ))}
              </div>
            ) : (
              <div className="empty-card"><div className="empty-icon"><Building2 size={20} /></div><h3>Your team starts here</h3><p>Create a team, choose a name, and invite the people you work with. You’ll be the owner automatically.</p><button className="button primary small" onClick={onCreate}><Plus size={13} /> Create my first team</button></div>
            )}
          </div>
        </section>
        <section className="panel">
          <div className="panel-heading"><div><h2>A good place to start</h2><p>Three small steps to make your workspace yours.</p></div><Sparkles size={16} color="#4bda62" /></div>
          <div className="panel-content">
            <QuickStep icon={<BadgeCheck size={14} />} title="Your account is connected" text="Your name and avatar are ready to use." complete />
            <QuickStep icon={<UserIcon />} title={profileReady ? "Your profile is ready" : "Add your role and intro"} text={profileReady ? "People on your team can find you." : "A few details help your teammates know who to ask."} complete={profileReady} onClick={() => onPage("profile")} />
            <QuickStep icon={<Users size={14} />} title={teams.length ? "Invite someone new" : "Create a team"} text={teams.length ? "Bring your teammates into the workspace." : "Start with a team name. You can invite people next."} onClick={() => teams.length ? onPage("teams") : onCreate()} />
          </div>
        </section>
      </div>
      <div className="notice" style={{ marginTop: 15 }}><ShieldCheck size={14} style={{ verticalAlign: "middle", marginRight: 7 }} />Your workspace is private. People only see the teams and profiles they have permission to access.</div>
    </>
  );
}
function Kpi({ icon, label, value, note }: { icon: ReactNode; label: string; value: string; note: string }) {
  return <div className="kpi-card"><div className="kpi-top"><span>{label}</span>{icon}</div><div className="kpi-value">{value}</div><div className="kpi-note">{note}</div></div>;
}
function QuickStep({ icon, title, text, complete = false, onClick }: { icon: ReactNode; title: string; text: string; complete?: boolean; onClick?: () => void }) {
  return <button className="quick-row" onClick={onClick} disabled={!onClick} style={{ width: "100%", border: 0, textAlign: "left", background: "transparent", cursor: onClick ? "pointer" : "default" }}>
    <span className="quick-row-icon">{complete ? <Check size={14} /> : icon}</span><span><strong>{title}</strong><small>{text}</small></span>{onClick && <ChevronRight size={13} color="#78837c" />}
  </button>;
}
function CrownIcon() {
  return <BadgeCheck size={10} />;
}

function TeamsPage({ user, teams, team, role, onSelect, onCreate, refresh, notify, query }: {
  user: User; teams: Team[]; team: Team | null; role: Team["role"] | null; profile: Profile | null;
  onSelect: (id: string | null) => void; onCreate: () => void; refresh: () => Promise<void>;
  notify: (text: string, tone?: "success" | "warning") => void; query: string;
}) {
  const [members, setMembers] = useState<Member[]>([]);
  const [invites, setInvites] = useState<Invite[]>([]);
  const [peopleLoading, setPeopleLoading] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const canManage = role === "owner" || role === "admin";
  const search = query.trim().toLowerCase();
  const visibleMembers = members.filter((member) => {
    if (!search) return true;
    const profileText = [member.profile?.full_name, member.profile?.username, member.profile?.github_username, member.profile?.headline].filter(Boolean).join(" ").toLowerCase();
    return profileText.includes(search);
  });

  const loadPeople = useCallback(async () => {
    if (!supabase || !team) { setMembers([]); setInvites([]); return; }
    setPeopleLoading(true);
    const memberResult = await supabase.from("team_members")
      .select("user_id, role, joined_at, profile:profiles(id, username, full_name, headline, bio, avatar_url, github_username)")
      .eq("team_id", team.id)
      .order("joined_at", { ascending: true });
    if (memberResult.error) notify("Team members could not be loaded. Please try again.", "warning");
    const rows = (memberResult.data ?? []) as unknown as (Omit<Member, "profile"> & { profile: Profile | Profile[] | null })[];
    setMembers(rows.map((row) => ({ ...row, profile: Array.isArray(row.profile) ? row.profile[0] ?? null : row.profile })));
    if (canManage) {
      const inviteResult = await supabase.from("team_invites").select("id, email, role, expires_at, created_at").eq("team_id", team.id).is("accepted_at", null).order("created_at", { ascending: false });
      if (inviteResult.error) notify("Invitations could not be loaded.", "warning");
      setInvites((inviteResult.data ?? []) as Invite[]);
    } else {
      setInvites([]);
    }
    setPeopleLoading(false);
  }, [team?.id, canManage, notify]);

  useEffect(() => { void loadPeople(); }, [loadPeople]);

  const changeRole = async (member: Member, nextRole: Member["role"]) => {
    if (!supabase || !team) return;
    const { error } = await supabase.from("team_members").update({ role: nextRole }).eq("team_id", team.id).eq("user_id", member.user_id);
    if (error) notify(messageOf(error), "warning");
    else { notify("Member role updated."); await loadPeople(); }
  };
  const removeMember = async (member: Member) => {
    if (!supabase || !team) return;
    const label = member.profile?.full_name || member.profile?.github_username || "this person";
    if (!window.confirm("Remove " + label + " from " + team.name + "? They will lose access to this team.")) return;
    const { error } = await supabase.from("team_members").delete().eq("team_id", team.id).eq("user_id", member.user_id);
    if (error) notify(messageOf(error), "warning");
    else { notify("Member removed from the team."); await Promise.all([loadPeople(), refresh()]); }
  };
  const revokeInvite = async (invite: Invite) => {
    if (!supabase) return;
    const { error } = await supabase.from("team_invites").delete().eq("id", invite.id);
    if (error) notify(messageOf(error), "warning");
    else { notify("Invitation link revoked."); await loadPeople(); }
  };

  if (!teams.length) {
    return <><PageTitle title="Teams & people" text="Create a shared team space, then invite the people who make it work." /><div className="panel panel-content"><div className="empty-card"><div className="empty-icon"><Users size={20} /></div><h3>No teams yet</h3><p>Start a new team and invite your collaborators with a secure link. Your team membership stays private until you invite someone.</p><button className="button primary small" onClick={onCreate}><Plus size={13} /> Create a team</button></div></div></>;
  }

  return (
    <>
      <PageTitle title="Teams & people" text="Switch between teams, see who’s in each one, and invite someone new when you’re ready." action={<button className="button primary small" onClick={onCreate}><Plus size={13} /> New team</button>} />
      <div className="team-tabs">{teams.map((item) => <button key={item.id} className={"team-tab" + (item.id === team?.id ? " selected" : "")} onClick={() => onSelect(item.id)}><span className="team-mark">{initials(item.name)}</span><span>{item.name}</span><span className="tab-count">{item.memberCount}</span></button>)}</div>
      {team && <>
        <section className="panel">
          <div className="team-toolbar">
            <div><h2>{team.name}</h2><p>{team.description || "A shared place for your team."} · Created {dateShort(team.created_at)}</p></div>
            <div className="welcome-actions"><span className={"role-chip " + team.role}>{team.role}</span>{canManage && <button className="button primary small" onClick={() => setInviteOpen(true)}><Plus size={13} /> Invite people</button>}</div>
          </div>
          {peopleLoading ? <div className="panel-content"><div className="notice">Loading your team directory…</div></div> : (
            <div className="member-list">
              <div className="member-row" style={{ minHeight: 39, color: "#6f7a73", fontSize: 8 }}><span>PERSON</span><span className="member-cell">TEAM ROLE</span><span className="member-cell">JOINED</span><span /></div>
              {visibleMembers.map((member) => <div className="member-row" key={member.user_id}>
                <span className="member-main">
                  <MemberAvatar profile={member.profile} />
                  <span><strong>{member.profile?.full_name || member.profile?.github_username || "DualState member"}{member.user_id === user.id ? " (you)" : ""}</strong><small>{member.profile?.headline || (member.profile?.username ? "@" + member.profile.username + "#" + member.user_id.slice(0, 8) : member.profile?.github_username ? "@" + member.profile.github_username : "Team member")}</small></span>
                </span>
                <span className="member-cell">{member.role === "owner" ? <span className="role-chip owner"><BadgeCheck size={10} /> Owner</span> : member.role}</span>
                <span className="member-cell">{dateShort(member.joined_at)}</span>
                <span className="member-actions">
                  {canManage && member.role !== "owner" && member.user_id !== user.id && <>
                    <select className="role-select" value={member.role} aria-label={"Role for " + (member.profile?.full_name || "member")} onChange={(event) => void changeRole(member, event.target.value as Member["role"])}>
                      <option value="member">Member</option><option value="admin">Admin</option>
                    </select>
                    <button className="icon-button" onClick={() => void removeMember(member)} aria-label="Remove member" title="Remove member"><X size={13} /></button>
                  </>}
                </span>
              </div>)}
              {!visibleMembers.length && <div className="empty-card" style={{ margin: "15px 0" }}><p>{search ? "No team members match “" + query + "”. Try another name or username." : "This team doesn’t have any members yet."}</p></div>}
            </div>
          )}
        </section>

        <div className="team-details-grid">
          <section className="detail-card">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 12 }}>
              <div><h3>Pending invitations</h3><p>Share a link or revoke it at any time. Links expire after seven days.</p></div>
              {canManage && <button className="icon-button" onClick={() => setInviteOpen(true)} title="Create an invite" aria-label="Create an invite"><Plus size={14} /></button>}
            </div>
            {canManage ? invites.length ? <div className="invite-list">{invites.map((invite) => <div className="invite-row" key={invite.id}><Mail size={13} color="#819087" /><span className="invite-row-copy"><strong>{invite.email || "Anyone with the link"}</strong><small>{invite.role} · expires {dateShort(invite.expires_at)}</small></span><button className="icon-button" onClick={() => void revokeInvite(invite)} aria-label="Revoke invitation"><X size={12} /></button></div>)}</div> : <div className="notice">No pending invitations. Create a link when you’re ready to bring someone in.</div> : <div className="notice">Only team owners and admins can view or manage invitations.</div>}
          </section>
          <section className="detail-card">
            <h3>About this team</h3><p>{team.description || "Add a short description to help new members understand what this team does."}</p>
            <div className="settings-line"><span><strong>Team slug</strong><small>Use this when sharing workspace details.</small></span><span className="role-chip">{team.slug}</span></div>
            <div className="settings-line"><span><strong>Created</strong><small>Team workspace start date.</small></span><span className="member-cell">{dateShort(team.created_at)}</span></div>
          </section>
        </div>
      </>}
      {inviteOpen && team && <InviteModal team={team} user={user} onClose={() => setInviteOpen(false)} onCreated={async () => { await loadPeople(); }} notify={notify} />}
    </>
  );
}

function MemberAvatar({ profile }: { profile: Profile | null }) {
  return <span className="member-avatar">{profile?.avatar_url ? <img src={profile.avatar_url} alt="" /> : initials(profile?.full_name || profile?.github_username || "D")}</span>;
}
function PageTitle({ title, text, action }: { title: string; text: string; action?: ReactNode }) {
  return <div className="welcome-row page-title"><div><h1>{title}</h1><p>{text}</p></div>{action}</div>;
}

function CreateTeamModal({ user, onClose, onCreated }: {
  user: User; onClose: () => void; onCreated: (id: string) => Promise<void>;
}) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState("");

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!supabase) return;
    const trimmed = name.trim();
    const slug = makeSlug(trimmed);
    if (trimmed.length < 2) { setFormError("Use at least two characters for your team name."); return; }
    if (slug.length < 2) { setFormError("Add a letter or number to your team name."); return; }
    setBusy(true);
    setFormError("");
    const { data, error } = await supabase.from("teams")
      .insert({ name: trimmed, description: description.trim(), slug, owner_id: user.id })
      .select("id")
      .single();
    setBusy(false);
    if (error) {
      setFormError(error.message.includes("duplicate") ? "That team address is already in use. Try a slightly different name." : error.message);
      return;
    }
    await onCreated(data.id as string);
  };

  return <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="modal" role="dialog" aria-modal="true" aria-labelledby="create-team-title">
      <div className="modal-heading"><div><h2 id="create-team-title">Create your team</h2><p>Give your team a name. You’ll be added as its owner automatically.</p></div><button className="modal-close" onClick={onClose} aria-label="Close"><X size={15} /></button></div>
      <form onSubmit={(event) => void submit(event)}>
        <div className="field"><label htmlFor="team-name">Team name</label><input id="team-name" className="text-input" value={name} onChange={(event) => setName(event.target.value)} placeholder="e.g. Northstar Studio" minLength={2} maxLength={64} required autoFocus /><small>Keep it short so it’s easy to recognize in the workspace.</small></div>
        <div className="field"><label htmlFor="team-description">What does this team do? <span style={{ color: "#78837c", fontWeight: 400 }}>Optional</span></label><textarea id="team-description" className="text-area" value={description} onChange={(event) => setDescription(event.target.value)} placeholder="A short line to help people understand this team." maxLength={280} /></div>
        {formError && <div className="error-text" role="alert">{formError}</div>}
        <div className="modal-actions"><button type="button" className="button ghost small" onClick={onClose}>Cancel</button><button type="submit" className="button primary small" disabled={busy}>{busy ? <LoaderCircle size={13} className="spin-icon" /> : <Plus size={13} />} Create team</button></div>
      </form>
    </section>
  </div>;
}

function InviteModal({ team, user, onClose, onCreated, notify }: {
  team: Team; user: User; onClose: () => void; onCreated: () => Promise<void>;
  notify: (text: string, tone?: "success" | "warning") => void;
}) {
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<"member" | "admin">("member");
  const [inviteUrl, setInviteUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState("");

  const createInvite = async (event: FormEvent) => {
    event.preventDefault();
    if (!supabase) return;
    setBusy(true);
    setFormError("");
    const bytes = crypto.getRandomValues(new Uint8Array(32));
    const code = Array.from(bytes).map((byte) => byte.toString(16).padStart(2, "0")).join("");
    const tokenHash = await hashInvite(code);
    const { error } = await supabase.from("team_invites").insert({
      team_id: team.id,
      invited_by: user.id,
      email: email.trim() || null,
      role,
      token_hash: tokenHash,
    });
    setBusy(false);
    if (error) { setFormError(error.message); return; }
    setInviteUrl(window.location.origin + "/?invite=" + code);
    await onCreated();
    notify("Invite created. Copy the link and send it to your teammate.");
  };

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(inviteUrl);
      notify("Invite link copied.");
    } catch {
      notify("Select the invite link and copy it.", "warning");
    }
  };

  return <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="modal" role="dialog" aria-modal="true" aria-labelledby="invite-title">
      <div className="modal-heading"><div><h2 id="invite-title">Invite people to {team.name}</h2><p>They’ll sign in with GitHub, Google, or an email link and join this team. Links expire in seven days.</p></div><button className="modal-close" onClick={onClose} aria-label="Close"><X size={15} /></button></div>
      {!inviteUrl ? <form onSubmit={(event) => void createInvite(event)}>
        <div className="field"><label htmlFor="invite-email">Email address <span style={{ color: "#78837c", fontWeight: 400 }}>Optional</span></label><input id="invite-email" className="text-input" type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="teammate@example.com" /><small>Use an email to make the link work for that person only. DualState creates a link; it does not send an email.</small></div>
        <div className="field"><label htmlFor="invite-role">Team role</label><select id="invite-role" className="select-input" value={role} onChange={(event) => setRole(event.target.value as "member" | "admin")}><option value="member">Member — view and participate</option><option value="admin">Admin — manage members and invites</option></select></div>
        {formError && <div className="error-text" role="alert">{formError}</div>}
        <div className="modal-actions"><button type="button" className="button ghost small" onClick={onClose}>Cancel</button><button type="submit" className="button primary small" disabled={busy}>{busy ? <LoaderCircle size={13} className="spin-icon" /> : <Link2 size={13} />} Create invite link</button></div>
      </form> : <div className="invite-result">
        <strong>Your invite link is ready</strong>
        <p>Copy it and send it to your teammate. Once they accept, the link can’t be reused.</p>
        <div className="invite-link-row"><input readOnly value={inviteUrl} onFocus={(event) => event.currentTarget.select()} aria-label="Invite link" /><button className="button primary small" onClick={() => void copyLink()}><Copy size={12} /> Copy</button></div>
        <div className="modal-actions"><button className="button secondary small" onClick={onClose}>Done</button><button className="button ghost small" onClick={() => { setInviteUrl(""); setEmail(""); }}>Create another</button></div>
      </div>}
    </section>
  </div>;
}

function ProfilePage({ user, profile, setProfile, notify }: {
  user: User; profile: Profile | null; setProfile: (profile: Profile | null) => void;
  notify: (text: string, tone?: "success" | "warning") => void;
}) {
  const [fullName, setFullName] = useState("");
  const [username, setUsername] = useState("");
  const [headline, setHeadline] = useState("");
  const [bio, setBio] = useState("");
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState("");

  useEffect(() => {
    setFullName(profile?.full_name || nameFor(user, profile));
    setUsername(profile?.username || "");
    setHeadline(profile?.headline || "");
    setBio(profile?.bio || "");
  }, [profile, user]);

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (!supabase) return;
    if (fullName.trim().length < 2) { setFormError("Add your name so teammates know who you are."); return; }
    setBusy(true);
    setFormError("");
    const changes = {
      full_name: fullName.trim(),
      username: username.trim() || null,
      headline: headline.trim(),
      bio: bio.trim(),
    };
    const { data, error } = await supabase.from("profiles").update(changes).eq("id", user.id).select("*").single();
    setBusy(false);
    if (error) {
      setFormError(error.message.includes("duplicate") ? "That username is already taken. Try another one." : error.message);
      return;
    }
    setProfile(data as Profile);
    notify("Your profile is saved.");
  };

  const picture = avatarFor(user, profile);
  return <>
    <PageTitle title="My profile" text="Add a few details so your teammates can find you and know what you do." />
    <div className="profile-grid">
      <form className="panel profile-form" onSubmit={(event) => void save(event)}>
        {!profile && <div className="notice warning" style={{ marginBottom: 15 }}>Your profile record is still being prepared. Refresh this page in a moment.</div>}
        <div className="form-row">
          <div className="field"><label htmlFor="profile-name">Display name</label><input id="profile-name" className="text-input" value={fullName} onChange={(event) => setFullName(event.target.value)} maxLength={80} required /></div>
          <div className="field"><label htmlFor="profile-username">Username</label><input id="profile-username" className="text-input" value={username} onChange={(event) => setUsername(event.target.value)} placeholder="alexm" pattern="[A-Za-z0-9_]{2,32}" maxLength={32} /><small>Letters, numbers, and underscores. Your shareable handle adds a unique ID, such as @{username || "alexm"}#1234abcd.</small></div>
        </div>
        <div className="field"><label htmlFor="profile-headline">What do you do?</label><input id="profile-headline" className="text-input" value={headline} onChange={(event) => setHeadline(event.target.value)} placeholder="Product designer at Northstar" maxLength={80} /><small>A short role or specialty helps teammates know what to ask you about.</small></div>
        <div className="field"><label htmlFor="profile-bio">A little about you</label><textarea id="profile-bio" className="text-area" value={bio} onChange={(event) => setBio(event.target.value)} placeholder="What are you working on? What do you enjoy?" maxLength={500} /><small>{bio.length}/500 characters</small></div>
        {formError && <div className="error-text" role="alert">{formError}</div>}
        <button className="button primary small" type="submit" disabled={busy || !profile}>{busy ? <LoaderCircle size={13} className="spin-icon" /> : <Check size={13} />} Save profile</button>
      </form>
      <aside className="panel profile-preview">
        <div className="profile-avatar">{picture ? <img src={picture} alt="" /> : initials(fullName || "D")}</div>
        <h2>{fullName || "Your name"}</h2>
        <span className="profile-handle">{username ? "@" + username + "#" + user.id.slice(0, 8) : profile?.github_username ? "@" + profile.github_username + "#" + user.id.slice(0, 8) : "Add a username if you like"}</span>
        {headline && <div className="profile-handle" style={{ marginTop: 10 }}>{headline}</div>}
        <div className="profile-bio">{bio || "Your introduction will show here. Keep it short and let your teammates know what you’re focused on."}</div>
        <div className="settings-line"><span><strong>Signed in with {authProviderName(user)}</strong><small>{user.email || "Your email is private"}</small></span>{authProviderName(user) === "GitHub" ? <GithubIcon size={16} color="#4bda62" /> : <BadgeCheck size={16} color="#4bda62" />}</div>
      </aside>
    </div>
  </>;
}

function ActivityPage({ teams }: { teams: Team[] }) {
  const sorted = [...teams].sort((a, b) => new Date(b.joinedAt).getTime() - new Date(a.joinedAt).getTime());
  return <>
    <PageTitle title="Activity" text="A simple timeline of the teams you’ve joined and the places you help lead." />
    <section className="panel">
      <div className="panel-heading"><div><h2>Your team activity</h2><p>Team membership changes are shown here.</p></div><Clock3 size={15} color="#4bda62" /></div>
      <div className="panel-content">
        {sorted.length ? sorted.map((team) => <div className="quick-row" key={team.id}>
          <span className="quick-row-icon">{team.role === "owner" ? <Building2 size={14} /> : <Users size={14} />}</span>
          <span><strong>{team.role === "owner" ? "You started " + team.name : "You joined " + team.name}</strong><small>{team.description || "A new space for your work"} · {dateShort(team.joinedAt)}</small></span>
          <span className={"role-chip " + team.role}>{team.role}</span>
        </div>) : <div className="empty-card"><div className="empty-icon"><Activity size={19} /></div><h3>Your activity will show here</h3><p>Create or join a team and this page will keep track of your team memberships.</p></div>}
      </div>
    </section>
  </>;
}

function SettingsPage({ user, profile, teams, signOut, onPage }: {
  user: User; profile: Profile | null; teams: Team[]; signOut: () => Promise<void>; onPage: (page: Page) => void;
}) {
  const adminTeams = teams.filter((team) => team.role === "owner" || team.role === "admin").length;
  return <>
    <PageTitle title="Settings" text="Manage how you access DualState and where you have a role." />
    <div className="profile-grid">
      <div>
        <section className="panel settings-card">
          <h2>Account access</h2><p>Your account uses {authProviderName(user)}. Your profile uses details you can edit at any time.</p>
          <div className="settings-line"><span><strong>Signed in with {authProviderName(user)}</strong><small>{user.user_metadata?.user_name ? "@" + user.user_metadata.user_name : user.email || "Connected account"}</small></span><span className="status-pill"><i /> Connected</span></div>
          <div className="settings-line"><span><strong>GitHub profile</strong><small>Your avatar and public name help teammates recognize you.</small></span><a className="icon-button" href={"https://github.com/" + (profile?.github_username || user.user_metadata?.user_name || "")} target="_blank" rel="noreferrer" aria-label="Open GitHub profile"><ExternalLink size={13} /></a></div>
          <div style={{ marginTop: 14 }}><button className="button secondary small" onClick={() => onPage("profile")}>Edit my profile <ArrowRight size={12} /></button></div>
        </section>
        <section className="panel settings-card">
          <h2>Your teams</h2><p>You belong to {teams.length} {teams.length === 1 ? "team" : "teams"}. You can manage {adminTeams} {adminTeams === 1 ? "team" : "teams"}.</p>
          <div className="settings-line"><span><strong>Team memberships</strong><small>Owners and admins can invite people and manage roles.</small></span><button className="button ghost small" onClick={() => onPage("teams")}>Open teams <ArrowRight size={12} /></button></div>
        </section>
      </div>
      <div>
        <section className="panel settings-card">
          <h2>Plan & billing</h2><p>You’re on the Starter preview plan. No payment details are stored.</p>
          <div className="settings-line"><span><strong>Starter</strong><small>Profiles, teams, and invite links</small></span><span className="role-chip owner">Active</span></div>
          <div className="notice warning" style={{ marginTop: 12 }}>Paid plans are visible on the website, but checkout is not connected yet.</div>
        </section>
        <section className="panel settings-card">
          <h2>Sign out</h2><p>Sign out of this browser. You can come back any time with GitHub.</p>
          <button className="button secondary small" onClick={() => void signOut()}><LogOut size={13} /> Sign out</button>
        </section>
      </div>
    </div>
  </>;
}

