import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import type { User } from '@supabase/supabase-js';
import {
  Activity, ArrowDown, ArrowUp, Check, ChevronDown, CircleHelp, Code2, Command, FileCode2,
  FilePenLine, FolderGit2, GitBranch, LoaderCircle, LockKeyhole, MessageSquarePlus, MoreHorizontal, RefreshCw,
  PanelRight, Plus, Search, Settings2, ShieldCheck, Sparkles, Users, WandSparkles, X, Home, Menu,
} from 'lucide-react';
import type { Project, SourceFile, State } from '../../../packages/shared/src/index';
import { api } from './api';
import { supabase } from './lib/supabase';
import './ai-studio.css';

type TeamOption = { id: string; name: string; memberCount: number; role: string };
type ProfileOption = { username: string | null; full_name: string; avatar_url: string | null };
type Conversation = { id: string; owner_id: string; team_id: string | null; title: string; created_at: string; updated_at: string };
type ChatMessage = { id: string; conversation_id: string; user_id: string; role: 'user' | 'assistant' | 'status'; content: string; provider: string | null; mentions?: string[]; created_at: string };
type TeamPerson = { user_id: string; username: string | null; full_name: string; avatar_url: string | null };
type ProviderId = 'openai' | 'anthropic' | 'openrouter' | 'xai' | 'google';
type Effort = 'low' | 'medium' | 'high' | 'extra high';
type StudioStatus = 'idle' | 'searching' | 'thinking' | 'writing' | 'completed';
type PatchDraft = { path: string; content: string; revision: string; summary: string };

const providers: { id: ProviderId; name: string; model: string; options: string[]; url: string; hint: string }[] = [
  { id: 'openai', name: 'OpenAI', model: 'gpt-6.2-astra', options: ['gpt-6.2-astra', 'gpt-6.1-terra', 'gpt-5.3-codex'], url: 'https://platform.openai.com/api-keys', hint: 'OpenAI API key' },
  { id: 'anthropic', name: 'Claude', model: 'claude-sonnet-5', options: ['claude-sonnet-5', 'claude-opus-5', 'claude-haiku-4-5'], url: 'https://console.anthropic.com/settings/keys', hint: 'Anthropic API key' },
  { id: 'openrouter', name: 'OpenRouter', model: 'openrouter/auto', options: ['openrouter/auto', 'anthropic/claude-sonnet-5', 'openai/gpt-6.2-astra', 'x-ai/grok-4.7'], url: 'https://openrouter.ai/settings/keys', hint: 'OpenRouter API key' },
  { id: 'xai', name: 'xAI', model: 'grok-4.7', options: ['grok-4.7', 'grok-4.6', 'grok-4.5'], url: 'https://console.x.ai/team/default/api-keys', hint: 'xAI API key' },
  { id: 'google', name: 'Google AI', model: 'gemini-3.8-flash', options: ['gemini-3.8-flash', 'gemini-3.1-pro-preview', 'gemini-3.5-flash'], url: 'https://aistudio.google.com/app/apikey', hint: 'Google AI API key' },
];
const defaultModels = Object.fromEntries(providers.map(provider => [provider.id, provider.model])) as Record<ProviderId, string>;
const effortOptions: Effort[] = ['low', 'medium', 'high', 'extra high'];
const keyName = (provider: ProviderId, userId: string) => `dualstate-byok-${userId}-${provider}`;
const conversationTitle = (prompt: string) => prompt.trim().replace(/\s+/g, ' ').slice(0, 62) || 'New chat';
const safeError = (error: unknown) => error instanceof Error ? error.message
  : error && typeof error === 'object' && 'message' in error ? String(error.message)
    : typeof error === 'string' ? error : 'Something went wrong. Please try again.';

function displayName(user: User, profile?: ProfileOption | null) {
  return profile?.full_name || user.user_metadata?.full_name || user.user_metadata?.name || user.user_metadata?.user_name || 'You';
}
function initials(name: string) { return name.trim().split(/\s+/).slice(0, 2).map(part => part[0] ?? '').join('').toUpperCase() || 'D'; }
function pathFor(project: string, state: string) { return `/projects/${encodeURIComponent(project)}/states/${encodeURIComponent(state)}`; }
function ago(value: string) {
  const seconds = Math.max(0, Math.floor((Date.now() - new Date(value).getTime()) / 1000));
  return seconds < 60 ? 'just now' : seconds < 3600 ? `${Math.floor(seconds / 60)}m ago` : seconds < 86400 ? `${Math.floor(seconds / 3600)}h ago` : new Date(value).toLocaleDateString();
}

export function AiStudio({ user, profile, teams, selectedTeamId, onSelectTeam, onOpenRepositories, onOpenTeams, onOpenProfile, onOpenHome, notify }: {
  user: User; profile: ProfileOption | null; teams: TeamOption[]; selectedTeamId: string | null;
  onSelectTeam: (id: string | null) => void; onOpenRepositories: () => void; onOpenTeams: () => void;
  onOpenProfile: () => void; onOpenHome: () => void; notify: (text: string, tone?: 'success' | 'warning') => void;
}) {
  const [scopeTeamId, setScopeTeamId] = useState<string | null>(selectedTeamId);
  const [providerId, setProviderId] = useState<ProviderId>('openai');
  const [model, setModel] = useState(defaultModels.openai);
  const [modelCatalog, setModelCatalog] = useState<Record<ProviderId, string[]>>(() => Object.fromEntries(providers.map(provider => [provider.id, provider.options])) as Record<ProviderId, string[]>);
  const [modelReasoning, setModelReasoning] = useState<Record<string, boolean>>({});
  const [modelsLoading, setModelsLoading] = useState(false);
  const [modelsNotice, setModelsNotice] = useState('');
  const [effort, setEffort] = useState<Effort>('high');
  const [keyVersion, setKeyVersion] = useState(0);
  const [keyDialog, setKeyDialog] = useState(false);
  const [settingsTab, setSettingsTab] = useState<'providers' | 'skills' | 'integrations'>('providers');
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [authorNames, setAuthorNames] = useState<Record<string, string>>({});
  const [teamPeople, setTeamPeople] = useState<TeamPerson[]>([]);
  const [mentionTarget, setMentionTarget] = useState<string | null>(null);
  const [loadingChats, setLoadingChats] = useState(true);
  const [chatError, setChatError] = useState('');
  const [projects, setProjects] = useState<Project[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState('');
  const [selectedStateId, setSelectedStateId] = useState('');
  const [files, setFiles] = useState<SourceFile[]>([]);
  const [selectedPath, setSelectedPath] = useState('');
  const [focusedFile, setFocusedFile] = useState<SourceFile | null>(null);
  const [includeFile, setIncludeFile] = useState(true);
  const [projectError, setProjectError] = useState('');
  const [busyContext, setBusyContext] = useState(false);
  const [input, setInput] = useState('');
  const [mode, setMode] = useState<'chat' | 'edit'>('chat');
  const [status, setStatus] = useState<StudioStatus>('idle');
  const [statusText, setStatusText] = useState('Ready when you are');
  const [pendingPatch, setPendingPatch] = useState<PatchDraft | null>(null);
  const [applyingPatch, setApplyingPatch] = useState(false);
  const [localError, setLocalError] = useState('');
  const [skills, setSkills] = useState<Record<string, boolean>>({ codeReview: true, explain: true, tests: true, docs: false });
  const [showInspector, setShowInspector] = useState(() => typeof window !== 'undefined' && window.matchMedia('(min-width: 901px)').matches);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const currentProvider = providers.find(provider => provider.id === providerId)!;
  const hasKey = useMemo(() => Boolean(sessionStorage.getItem(keyName(providerId, user.id))), [providerId, user.id, keyVersion]);
  const nativeEffort = providerId === 'xai' ? /grok-4\.7/i.test(model)
    : providerId === 'openrouter' ? Boolean(modelReasoning[model])
      : providerId === 'anthropic' ? /claude-(?:sonnet|opus)-(?:4-[6-9]|5)|claude-(?:fable|mythos)/i.test(model)
        : providerId === 'openai' ? /^(?:o[1-9]|gpt-(?:5|6))/i.test(model) : false;
  const supportsExtraHigh = (providerId === 'xai' && /grok-4\.7/i.test(model))
    || (providerId === 'openai' && /^gpt-6/i.test(model))
    || (providerId === 'openrouter' && modelReasoning[model] && /(?:gpt-6|grok-4\.7|o[134])/i.test(model));
  const availableEfforts = nativeEffort && !supportsExtraHigh ? effortOptions.slice(0, 3) : effortOptions;
  const currentTeam = teams.find(team => team.id === scopeTeamId) ?? null;
  const project = projects.find(item => item.id === selectedProjectId) ?? null;
  const state = project?.states.find(item => item.id === selectedStateId) ?? null;
  const currentConversation = conversations.find(item => item.id === conversationId) ?? null;
  const profileHandle = profile?.username ? `${profile.username}#${user.id.slice(0, 8)}` : `member#${user.id.slice(0, 8)}`;
  const mentionMatch = input.match(/(?:^|\s)@([\w.-]*)$/);
  const mentionOptions = mentionMatch && scopeTeamId ? teamPeople.filter(person =>
    `${person.username ?? ''} ${person.full_name}`.toLowerCase().includes(mentionMatch[1].toLowerCase()) && person.user_id !== user.id).slice(0, 5) : [];

  useEffect(() => { setScopeTeamId(selectedTeamId); }, [selectedTeamId]);
  useEffect(() => { setModel(defaultModels[providerId]); }, [providerId]);

  const loadConversations = useCallback(async (preserve = true) => {
    if (!supabase) { setChatError('Connect Supabase to save private and team chats.'); setLoadingChats(false); return; }
    setLoadingChats(true); setChatError('');
    let query = supabase.from('ai_conversations').select('id, owner_id, team_id, title, created_at, updated_at');
    query = scopeTeamId ? query.eq('team_id', scopeTeamId) : query.is('team_id', null).eq('owner_id', user.id);
    const result = await query.order('updated_at', { ascending: false }).limit(40);
    if (result.error) {
      setChatError(result.error.code === '42P01' || result.error.code === 'PGRST205'
        ? 'Team chat storage is not ready yet. Apply the included Supabase migration to enable synced chats.'
        : result.error.message);
      setConversations([]); setConversationId(null); setMessages([]);
    } else {
      const rows = result.data as Conversation[];
      setConversations(rows);
      const selected = preserve && rows.some(row => row.id === conversationId) ? conversationId : rows[0]?.id ?? null;
      setConversationId(selected);
    }
    setLoadingChats(false);
  }, [scopeTeamId, user.id, conversationId]);

  const loadMessages = useCallback(async (targetConversationId = conversationId) => {
    if (!supabase || !targetConversationId) { setMessages([]); return; }
    const result = await supabase.from('ai_messages')
      .select('id, conversation_id, user_id, role, content, provider, mentions, created_at')
      .eq('conversation_id', targetConversationId).order('created_at', { ascending: true }).limit(250);
    if (result.error) setChatError(result.error.message);
    else {
      const rows = result.data as ChatMessage[];
      setMessages(current => {
        const merged = new Map(current.filter(message => message.conversation_id === targetConversationId).map(message => [message.id, message]));
        for (const message of rows) merged.set(message.id, message);
        return [...merged.values()].sort((left, right) => left.created_at.localeCompare(right.created_at));
      });
      const authors = [...new Set(rows.map(row => row.user_id))];
      if (authors.length) {
        const people = await supabase.from('profiles').select('id, full_name, username').in('id', authors);
        if (!people.error) setAuthorNames(Object.fromEntries((people.data ?? []).map(person => [person.id, person.full_name || person.username || `member#${person.id.slice(0, 8)}`])));
      }
    }
  }, [conversationId]);

  useEffect(() => { void loadConversations(); }, [loadConversations]);
  useEffect(() => { void loadMessages(); }, [loadMessages]);
  useEffect(() => {
    let active = true;
    if (!supabase || !scopeTeamId) { setTeamPeople([]); return; }
    void supabase.from('team_members').select('user_id, profile:profiles(username, full_name, avatar_url)').eq('team_id', scopeTeamId)
      .then(result => {
        if (!active) return;
        const rows = (result.data ?? []) as unknown as { user_id: string; profile: TeamPerson | TeamPerson[] | null }[];
        setTeamPeople(rows.flatMap(row => {
          const item = Array.isArray(row.profile) ? row.profile[0] : row.profile;
          return item ? [{ ...item, user_id: row.user_id }] : [];
        }));
      });
    return () => { active = false; };
  }, [scopeTeamId]);
  useEffect(() => {
    if (!supabase || !conversationId) return;
    const channel = supabase.channel(`dualstate-ai-${conversationId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'ai_messages', filter: `conversation_id=eq.${conversationId}` }, () => { void loadMessages(); })
      .subscribe();
    return () => { void supabase?.removeChannel(channel); };
  }, [conversationId, loadMessages]);

  useEffect(() => {
    let active = true;
    void api<Project[]>('/projects').then(rows => {
      if (!active) return;
      setProjects(rows);
      setSelectedProjectId(current => rows.some(item => item.id === current) ? current : rows[0]?.id ?? '');
      setProjectError('');
    }).catch(error => { if (active) setProjectError(safeError(error)); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!project) { setSelectedStateId(''); return; }
    setSelectedStateId(current => project.states.some(item => item.id === current && !item.archived)
      ? current : project.states.find(item => item.id !== 'stable' && !item.archived)?.id ?? project.states[0]?.id ?? '');
  }, [project?.id]);

  const loadFiles = useCallback(async () => {
    if (!project || !state) { setFiles([]); setFocusedFile(null); setSelectedPath(''); return; }
    setBusyContext(true); setProjectError('');
    try {
      const rows = await api<SourceFile[]>(pathFor(project.id, state.id) + '/files');
      setFiles(rows);
      setSelectedPath(current => rows.some(file => file.path === current) ? current : rows[0]?.path ?? '');
    } catch (error) { setProjectError(safeError(error)); setFiles([]); setFocusedFile(null); }
    finally { setBusyContext(false); }
  }, [project?.id, state?.id]);

  useEffect(() => { void loadFiles(); }, [loadFiles]);

  useEffect(() => {
    if (!project || !state || !selectedPath) { setFocusedFile(null); return; }
    let active = true;
    void api<SourceFile>(pathFor(project.id, state.id) + '/file?path=' + encodeURIComponent(selectedPath))
      .then(file => { if (active) setFocusedFile(file); })
      .catch(error => { if (active) { setFocusedFile(null); setProjectError(safeError(error)); } });
    return () => { active = false; };
  }, [project?.id, state?.id, selectedPath]);

  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }); }, [messages.length, status]);

  function changeScope(next: string) {
    const id = next || null;
    setScopeTeamId(id); onSelectTeam(id); setConversationId(null); setMessages([]); setPendingPatch(null);
  }

  async function createConversation(title: string): Promise<Conversation> {
    if (!supabase) throw new Error('Supabase is not connected.');
    const result = await supabase.from('ai_conversations').insert({ owner_id: user.id, team_id: scopeTeamId, title: conversationTitle(title) })
      .select('id, owner_id, team_id, title, created_at, updated_at').single();
    if (result.error) throw result.error;
    const conversation = result.data as Conversation;
    setConversations(current => [conversation, ...current]); setConversationId(conversation.id); setMessages([]);
    return conversation;
  }

  function buildSystemPrompt(editMode: boolean) {
    const skillsText = [skills.codeReview && 'Review code for correctness and maintainability.', skills.explain && 'Explain decisions in plain language.',
      skills.tests && 'Suggest relevant tests and edge cases.', skills.docs && 'Mention documentation that should change.'].filter(Boolean).join(' ');
    const fileContext = includeFile && focusedFile
      ? `\n\nFocused repository file: ${focusedFile.path}\nRevision: ${focusedFile.revision}\n\n\u0060\u0060\u0060\n${focusedFile.content.slice(0, 26000)}\n\u0060\u0060\u0060`
      : '';
    const repoContext = project && state ? `\nRepository workspace: ${project.name}\nProject ID: ${project.id}\nWorking state: ${state.name} (${state.branch}), revision ${state.head}.` : '\nNo repository file is selected. Ask a concise follow-up if code context is needed.';
    const peopleContext = currentTeam && teamPeople.length ? `\nTeam members: ${teamPeople.map(person => `${person.full_name || person.username || 'Teammate'} (@${person.username ?? 'member'}#${person.user_id.slice(0, 8)})`).join(', ')}.` : '';
    const base = `You are Pip, the careful AI teammate inside DualState. Give useful, clear answers and state uncertainty. You are helping a team work on a GitHub repository before changes are published. Requested effort: ${effort}. Match the depth to this preference without revealing private chain-of-thought. ${skillsText}${repoContext}${fileContext}${peopleContext}`;
    return editMode ? `${base}\n\nThe user requested a repository edit. Return only valid JSON with this shape: {"message":"brief explanation","files":[{"path":"${selectedPath}","content":"the complete replacement text for the selected file"}]}. Only edit the focused file. Do not invent paths. Keep the complete file content in JSON. If the file context is missing or the request should not change code, return {"message":"...","files":[]}.` : base;
  }

  async function invokeModel(history: ChatMessage[], prompt: string, editMode: boolean) {
    const key = sessionStorage.getItem(keyName(providerId, user.id));
    if (!key) throw new Error(`Add your ${currentProvider.name} key in AI settings first.`);
    const system = buildSystemPrompt(editMode);
    const nativeEffortValue = effort === 'extra high' ? 'xhigh' : effort;
    const messagesForModel = [...history.filter(message => message.role !== 'status').slice(-18).map(message => ({
      role: message.role === 'assistant' ? 'assistant' : 'user', content: message.content,
    })), { role: 'user', content: prompt }];
    if (providerId === 'anthropic') {
      const adaptiveThinking = nativeEffort;
      const response = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' },
        body: JSON.stringify({ model, max_tokens: 4096, system, messages: messagesForModel,
          ...(adaptiveThinking ? { thinking: { type: 'adaptive' }, output_config: { effort: nativeEffortValue } } : {}) }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error?.message ?? `Claude returned ${response.status}. Check the key and model.`);
      return String((payload.content ?? []).filter((part: { type?: string }) => part.type === 'text').map((part: { text?: string }) => part.text ?? '').join('\n'));
    }
    if (providerId === 'google') {
      const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
        method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({ systemInstruction: { parts: [{ text: system }] }, contents: messagesForModel.map(message => ({ role: message.role === 'assistant' ? 'model' : 'user', parts: [{ text: message.content }] })), generationConfig: { maxOutputTokens: 4096 } }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error?.message ?? `Google AI returned ${response.status}. Check the key and model.`);
      return String(payload.candidates?.[0]?.content?.parts?.map((part: { text?: string }) => part.text ?? '').join('') ?? 'The model returned an empty response.');
    }
    if (providerId === 'openai') {
      const requestBody: Record<string, unknown> = {
        model, instructions: system, input: messagesForModel, max_output_tokens: 4096, store: false,
      };
      if (/^(?:o[1-9]|gpt-(?:5|6))/i.test(model)) requestBody.reasoning = { effort: nativeEffortValue };
      const response = await fetch('https://api.openai.com/v1/responses', {
        method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` }, body: JSON.stringify(requestBody),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error?.message ?? `OpenAI returned ${response.status}. Check the key and model.`);
      const outputText = payload.output_text ?? (payload.output ?? []).flatMap((item: { content?: { type?: string; text?: string }[] }) => item.content ?? [])
        .filter((part: { type?: string }) => part.type === 'output_text').map((part: { text?: string }) => part.text ?? '').join('');
      return String(outputText || 'The model returned an empty response.');
    }
    const endpoint = providerId === 'openrouter' ? 'https://openrouter.ai/api/v1/chat/completions' : 'https://api.x.ai/v1/chat/completions';
    const headers: Record<string, string> = { 'content-type': 'application/json', authorization: `Bearer ${key}` };
    if (providerId === 'openrouter') { headers['HTTP-Referer'] = window.location.origin; headers['X-Title'] = 'DualState'; }
    const requestBody: Record<string, unknown> = { model, messages: [{ role: 'system', content: system }, ...messagesForModel], max_tokens: 4096, temperature: 0.2 };
    if (providerId === 'openrouter' && modelReasoning[model]) requestBody.reasoning = { effort: nativeEffortValue };
    if (providerId === 'xai' && /grok-4\.7/i.test(model)) requestBody.reasoning_effort = nativeEffortValue;
    const response = await fetch(endpoint, { method: 'POST', headers, body: JSON.stringify(requestBody) });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error?.message ?? `${currentProvider.name} returned ${response.status}. Check the key and model.`);
    const content = payload.choices?.[0]?.message?.content;
    return typeof content === 'string' ? content : Array.isArray(content) ? content.map((part: { text?: string }) => part.text ?? '').join('') : 'The model returned an empty response.';
  }

  function parsePatch(raw: string): PatchDraft | null {
    if (!focusedFile) return null;
    try {
      const clean = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
      const parsed = JSON.parse(clean) as { message?: string; files?: { path?: string; content?: string }[] };
      const file = parsed.files?.[0];
      if (!file || file.path !== focusedFile.path || typeof file.content !== 'string') return null;
      return { path: file.path, content: file.content, revision: focusedFile.revision, summary: parsed.message ?? 'Pip drafted an update for this file.' };
    } catch { return null; }
  }

  async function submitPrompt(event?: FormEvent, override?: string, forceEdit = false) {
    event?.preventDefault();
    const prompt = (override ?? input).trim();
    const editing = forceEdit || mode === 'edit';
    if (!prompt || status === 'thinking' || status === 'searching' || status === 'writing') return;
    if (editing && !focusedFile) { setLocalError('Choose a file from the repository panel before asking Pip to edit it.'); return; }
    if (!sessionStorage.getItem(keyName(providerId, user.id))) { setKeyDialog(true); return; }
    if (!supabase) { setLocalError('Supabase is not connected, so this chat cannot be saved.'); return; }
    setLocalError(''); setPendingPatch(null); setStatus('searching'); setStatusText(project ? 'Gathering the selected repository context…' : 'Getting your workspace ready…');
    let conversation = currentConversation;
    try {
      if (!conversation) conversation = await createConversation(prompt);
      const activeMention = mentionTarget && prompt.includes(`#${mentionTarget.slice(0, 8)}`) ? mentionTarget : null;
      const userInsert = await supabase.from('ai_messages').insert({ conversation_id: conversation.id, user_id: user.id, role: 'user', content: prompt, mentions: activeMention ? [activeMention] : [] })
        .select('id, conversation_id, user_id, role, content, provider, mentions, created_at').single();
      if (userInsert.error) throw userInsert.error;
      const history = [...messages, userInsert.data as ChatMessage];
      setMessages(history);
      setInput(''); setMentionTarget(null);
      setStatus('thinking'); setStatusText(`${currentProvider.name} is working${editing ? ' on a change draft' : ''}…`);
      const statusInsert = await supabase.from('ai_messages').insert({ conversation_id: conversation.id, user_id: user.id, role: 'status', content: `${displayName(user, profile)} asked ${currentProvider.name} to help${editing ? ' with a file change' : ''}…`, provider: `${currentProvider.name} · ${model}` })
        .select('id').single();
      if (statusInsert.error) throw statusInsert.error;
      const statusId = statusInsert.data.id as string;
      let responseText = '';
      try { responseText = await invokeModel(messages, prompt, editing); }
      catch (error) { responseText = `I couldn't reach ${currentProvider.name}. ${safeError(error)}\n\nYour prompt is saved, and no repository files were changed.`; }
      const patch = editing ? parsePatch(responseText) : null;
      if (patch) setPendingPatch(patch);
      const assistantContent = patch ? patch.summary : responseText;
      const update = await supabase.from('ai_messages').update({ role: 'assistant', content: assistantContent, provider: `${currentProvider.name} · ${model}` }).eq('id', statusId);
      if (update.error) throw update.error;
      setStatus('completed'); setStatusText(patch ? 'Change draft ready to review' : 'Response complete');
      window.setTimeout(() => { setStatus('idle'); setStatusText('Ready when you are'); }, 5000);
      await Promise.all([loadMessages(conversation.id), loadConversations()]);
    } catch (error) {
      setLocalError(safeError(error)); setStatus('idle'); setStatusText('Ready when you are');
      if (error instanceof Error && /relation .* does not exist|schema cache/i.test(error.message)) setChatError('Team chat storage is not ready. Apply the included Supabase migration.');
    }
  }

  async function applyPatch() {
    if (!project || !state || !pendingPatch) return;
    setApplyingPatch(true); setLocalError('');
    try {
      const saved = await api<SourceFile>(pathFor(project.id, state.id) + '/file', 'PUT', {
        path: pendingPatch.path, content: pendingPatch.content, revision: pendingPatch.revision,
      });
      setPendingPatch(null); setMode('chat');
      await loadFiles();
      notify(`Saved ${saved.path} to ${state.name}. Review it in your repository workspace before publishing.`);
    } catch (error) { setLocalError(`The draft was not saved. ${safeError(error)} Refresh the file and ask Pip to try again if another edit landed first.`); }
    finally { setApplyingPatch(false); }
  }

  function openNewChat() { setConversationId(null); setMessages([]); setPendingPatch(null); setInput(''); textareaRef.current?.focus(); }
  function providerChanged(value: ProviderId) { setProviderId(value); setModel(defaultModels[value]); }
  async function refreshModelCatalog() {
    const key = sessionStorage.getItem(keyName(providerId, user.id));
    if (!key) { setKeyDialog(true); setSettingsTab('providers'); setModelsNotice('Add this provider’s key first to load the models available to your account.'); return; }
    setModelsLoading(true); setModelsNotice('Checking models available to your key…');
    try {
      const base = providerId === 'openai' ? 'https://api.openai.com/v1/models'
        : providerId === 'anthropic' ? 'https://api.anthropic.com/v1/models?limit=1000'
          : providerId === 'openrouter' ? 'https://openrouter.ai/api/v1/models'
            : providerId === 'xai' ? 'https://api.x.ai/v1/models' : 'https://generativelanguage.googleapis.com/v1beta/models';
      const headers: Record<string, string> = providerId === 'google' ? { 'x-goog-api-key': key } : { authorization: `Bearer ${key}` };
      if (providerId === 'anthropic') { headers['x-api-key'] = key; headers['anthropic-version'] = '2023-06-01'; headers['anthropic-dangerous-direct-browser-access'] = 'true'; delete headers.authorization; }
      if (providerId === 'openrouter') { headers['HTTP-Referer'] = window.location.origin; headers['X-Title'] = 'DualState'; }
      const response = await fetch(base, { headers });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error?.message ?? `Model list returned ${response.status}.`);
      const rows = (payload.data ?? payload.models ?? []) as { id?: string; name?: string; supported_parameters?: string[]; supportedGenerationMethods?: string[] }[];
      const choices = rows.filter(row => providerId !== 'google' || !row.supportedGenerationMethods || row.supportedGenerationMethods.includes('generateContent'))
        .map(row => (row.id ?? row.name ?? '').replace(/^models\//, '')).filter(Boolean).slice(0, 1500);
      if (!choices.length) throw new Error('No chat models were returned. You can still enter a model ID manually.');
      const capabilities = Object.fromEntries(rows.map(row => {
        const id = (row.id ?? row.name ?? '').replace(/^models\//, '');
        return [id, Boolean(row.supported_parameters?.some(parameter => /reasoning/i.test(parameter)))];
      }));
      setModelCatalog(current => ({ ...current, [providerId]: choices }));
      setModelReasoning(current => ({ ...current, ...capabilities }));
      if (!choices.includes(model)) setModel(choices[0]);
      setModelsNotice(`${choices.length} models found for ${currentProvider.name}. Choose one or enter a model ID.`);
    } catch (error) {
      setModelsNotice(`${safeError(error)} You can still enter a model ID manually.`);
    } finally { setModelsLoading(false); }
  }
  function onComposerKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); void submitPrompt(); }
  }
  function askPip(review: boolean) {
    const request = review
      ? `Pip, review ${selectedPath || 'this repository'} for correctness, risky changes, missing tests, and likely impact. Summarize issues with evidence and recommend next steps. Do not apply anything.`
      : `Pip, propose a focused fix for ${selectedPath || 'the selected code'}. Explain what you would change and why.`;
    if (!review) setMode('edit');
    setInput(request); requestAnimationFrame(() => { textareaRef.current?.focus(); });
  }

  return <div className="ai-studio">
    <aside className={'ai-sidebar' + (mobileSidebarOpen ? ' mobile-open' : '')}>
      <div className="ai-sidebar-brand"><img src="/brand/dualstate-symbol-wave.svg" alt="DualState" /><span>dualstate</span><span className="ai-brand-spark">· AI</span><button onClick={() => setMobileSidebarOpen(false)} aria-label="Close navigation"><X size={15} /></button></div>
      <label className="ai-scope-label">WORKING SPACE</label>
      <div className="ai-scope-wrap"><Users size={14} /><select aria-label="Chat workspace" value={scopeTeamId ?? ''} onChange={event => changeScope(event.target.value)}>
        <option value="">Personal space</option>{teams.map(team => <option value={team.id} key={team.id}>{team.name} · team</option>)}
      </select><ChevronDown size={13} /></div>
      <button className="ai-new-chat" onClick={openNewChat}><MessageSquarePlus size={15} /> New chat <span>⌘ K</span></button>
      <div className="ai-nav-heading"><span>YOUR CHATS</span><button aria-label="New chat" onClick={openNewChat}><Plus size={14} /></button></div>
      <div className="ai-thread-list">
        {loadingChats && <div className="ai-side-empty"><LoaderCircle className="spin" size={14} /> Loading chats…</div>}
        {!loadingChats && conversations.map(item => <button key={item.id} className={'ai-thread' + (item.id === conversationId ? ' active' : '')} onClick={() => { setConversationId(item.id); setPendingPatch(null); setMobileSidebarOpen(false); }}>
          <MessageSquarePlus size={14} /><span>{item.title}</span><small>{ago(item.updated_at)}</small>
        </button>)}
        {!loadingChats && !conversations.length && <div className="ai-side-empty">No chats here yet.<br />Start with a prompt.</div>}
      </div>
      <div className="ai-sidebar-bottom">
        <button className="ai-nav-button" onClick={() => { setMobileSidebarOpen(false); onOpenHome(); }}><Home size={15} /> Workspace overview</button>
        <button className="ai-nav-button" onClick={() => { setMobileSidebarOpen(false); setSettingsTab('providers'); setKeyDialog(true); }}><Settings2 size={15} /> AI settings</button>
        <button className="ai-nav-button" onClick={() => { setMobileSidebarOpen(false); onOpenTeams(); }}><Users size={15} /> Teams & invitations{teams.length > 0 && <span className="ai-nav-count">{teams.length}</span>}</button>
        <button className="ai-user-button" onClick={() => { setMobileSidebarOpen(false); onOpenProfile(); }}>
          <span className="ai-avatar">{profile?.avatar_url ? <img src={profile.avatar_url} alt="" /> : initials(displayName(user, profile))}</span>
          <span><b>{displayName(user, profile)}</b><small>@{profileHandle}</small></span><MoreHorizontal size={15} />
        </button>
      </div>
    </aside>

    <main className="ai-main">
      <header className="ai-topbar">
        <button className="ai-mobile-menu" onClick={() => setMobileSidebarOpen(true)} aria-label="Open chats and navigation"><Menu size={16} /></button>
        <div className="ai-breadcrumb"><span>{currentTeam?.name ?? 'Personal space'}</span><span>/</span><strong>{currentConversation?.title ?? 'New chat'}</strong></div>
        <div className="ai-top-actions">
          <label className="ai-select-wrap" title="AI provider"><Sparkles size={14} /><select aria-label="AI provider" value={providerId} onChange={event => providerChanged(event.target.value as ProviderId)}>{providers.map(item => <option value={item.id} key={item.id}>{item.name}</option>)}</select><ChevronDown size={13} /></label>
          <label className="ai-model-wrap"><span>Model</span><input aria-label="Model ID" list="ai-model-suggestions" value={model} onChange={event => setModel(event.target.value)} /><datalist id="ai-model-suggestions">{modelCatalog[providerId].map(option => <option value={option} key={option} />)}</datalist></label>
          <button className="ai-refresh-models" onClick={() => void refreshModelCatalog()} disabled={modelsLoading} aria-label="Load available models" title={modelsNotice || 'Load models available to your key'}>{modelsLoading ? <LoaderCircle className="spin" size={13} /> : <RefreshCw size={13} />}</button>
          <label className="ai-effort-wrap" title={nativeEffort ? 'This model exposes a native reasoning effort control.' : 'This preference guides the model through the prompt.'}><span>Effort</span><select aria-label="Reasoning effort" value={effort} onChange={event => setEffort(event.target.value as Effort)}>{availableEfforts.map(value => <option key={value} value={value}>{value}</option>)}</select></label>
          <button className={'ai-key-button' + (hasKey ? ' ready' : '')} onClick={() => { setSettingsTab('providers'); setKeyDialog(true); }}><LockKeyhole size={13} />{hasKey ? 'Key ready' : 'Add key'}</button>
          <button className="ai-mobile-inspector" onClick={() => setShowInspector(value => !value)} aria-label="Toggle repository panel"><PanelRight size={16} /></button>
          <button className="ai-account-mini" onClick={onOpenProfile} title="Open profile">{profile?.avatar_url ? <img src={profile.avatar_url} alt="" /> : initials(displayName(user, profile))}</button>
        </div>
      </header>

      <div className="ai-body">
        <section className="ai-chat-column">
          {chatError && <div className="ai-inline-warning"><CircleHelp size={15} /><span>{chatError}</span><button onClick={() => void loadConversations(false)}>Retry</button></div>}
          {projectError && <div className="ai-inline-warning project"><FolderGit2 size={15} /><span>Repository context is unavailable: {projectError}</span><button onClick={onOpenRepositories}>Open repositories</button></div>}
          <div className="ai-chat-header">
            <div className="ai-chat-title"><span className="ai-pip-avatar"><Sparkles size={16} /></span><span><b>{currentConversation?.title ?? 'What are we building?'}</b><small>{currentTeam ? `Shared with ${currentTeam.memberCount} teammates` : 'Private to you'}{project ? ` · ${project.name}` : ''}</small></span></div>
            <div className="ai-header-right"><span className={'ai-activity-pill ' + status}><i />{statusText}</span><button onClick={() => setShowInspector(value => !value)} className="ai-icon-button" aria-label="Toggle context panel"><PanelRight size={15} /></button></div>
          </div>
          <div className="ai-messages" aria-live="polite">
            {!messages.length && !loadingChats && <div className="ai-welcome">
              <div className="ai-welcome-orb"><Sparkles size={21} /></div>
              <span className="ai-kicker">A calmer way to build together</span>
              <h1>What should we<br /><em>make better?</em></h1>
              <p>Ask a question, explore a repository, or let Pip prepare a change for you to review.</p>
              <div className="ai-suggestions">
                <button onClick={() => { setInput('Explain the architecture of this repository and point out the main entry points.'); void submitPrompt(undefined, 'Explain the architecture of this repository and point out the main entry points.'); }}><Code2 size={15} /><span><b>Understand this codebase</b><small>Get a clear map of what does what</small></span></button>
                <button onClick={() => { setMode('edit'); setInput('Pip, improve the selected file. Keep the change focused, explain the tradeoffs, and preserve the existing behavior.'); }}><WandSparkles size={15} /><span><b>Improve a file with Pip</b><small>Preview a safe, focused draft first</small></span></button>
                <button onClick={onOpenRepositories}><FolderGit2 size={15} /><span><b>Connect a repository</b><small>Bring a project into your workspace</small></span></button>
              </div>
            </div>}
          {messages.map(message => <MessageBubble key={message.id} message={message} own={message.user_id === user.id} currentUser={displayName(user, profile)} authorName={authorNames[message.user_id]} />)}
            <div ref={endRef} />
          </div>
          {pendingPatch && <div className="ai-patch-review">
            <div className="ai-patch-heading"><span><FilePenLine size={15} /> Draft change ready</span><button onClick={() => setPendingPatch(null)} aria-label="Discard draft"><X size={14} /></button></div>
            <p>{pendingPatch.summary}</p><code>{pendingPatch.path}</code>
            <pre>{pendingPatch.content}</pre>
            <div className="ai-patch-actions"><span>Nothing is saved until you choose Apply.</span><button className="ai-primary-button" onClick={() => void applyPatch()} disabled={applyingPatch}>{applyingPatch ? <LoaderCircle className="spin" size={14} /> : <Check size={14} />} Apply to workspace draft</button></div>
          </div>}
          {localError && <div className="ai-error-banner" role="alert"><CircleHelp size={14} />{localError}<button onClick={() => setLocalError('')} aria-label="Dismiss"><X size={13} /></button></div>}
          <form className="ai-composer" onSubmit={event => void submitPrompt(event)}>
            <div className="ai-composer-context">
              {project ? <span className="ai-context-chip"><FolderGit2 size={12} />{project.name}{state ? ` / ${state.name}` : ''}</span> : <button type="button" className="ai-context-add" onClick={onOpenRepositories}><Plus size={12} /> Add repository</button>}
              {focusedFile && includeFile && <span className="ai-context-chip"><FileCode2 size={12} />{focusedFile.path}</span>}
              <button type="button" className={'ai-mode-chip' + (mode === 'edit' ? ' selected' : '')} onClick={() => setMode(mode === 'edit' ? 'chat' : 'edit')} title="Pip can draft an update for the selected file"><FilePenLine size={12} />{mode === 'edit' ? 'Edit draft on' : 'Ask for a change'}</button>
            </div>
            {mentionOptions.length > 0 && <div className="ai-mention-menu" role="listbox" aria-label="Team members">
              {mentionOptions.map(person => <button key={person.user_id} type="button" role="option" onClick={() => {
                const start = input.lastIndexOf('@');
                const tag = `@${person.username ?? 'member'}#${person.user_id.slice(0, 8)} `;
                setInput(input.slice(0, start) + tag); setMentionTarget(person.user_id); textareaRef.current?.focus();
              }}><span className="ai-avatar">{person.avatar_url ? <img src={person.avatar_url} alt="" /> : initials(person.full_name || person.username || 'T')}</span><span><b>{person.full_name || person.username}</b><small>@{person.username ?? 'member'}#{person.user_id.slice(0, 8)}</small></span></button>)}
            </div>}
            <textarea ref={textareaRef} rows={3} value={input} onChange={event => setInput(event.target.value)} onKeyDown={onComposerKeyDown}
              placeholder={mode === 'edit' ? 'Describe the change Pip should prepare for the selected file…' : 'Ask Pip or your selected AI anything. Use @name to loop in a teammate…'} aria-label="Message DualState AI" />
            <div className="ai-composer-footer"><span>Shift + Enter for a new line <i /> BYOK · your key stays in this tab</span><button type="submit" className="ai-send-button" disabled={!input.trim() || ['searching', 'thinking', 'writing'].includes(status)} aria-label="Send message">{['searching', 'thinking', 'writing'].includes(status) ? <LoaderCircle size={15} className="spin" /> : <ArrowUp size={16} />}</button></div>
          </form>
          <div className="ai-chat-footnote"><ShieldCheck size={12} /> {nativeEffort ? 'Native reasoning control detected' : 'Effort is a prompt preference'} · Chat is saved{currentTeam ? ' for this team' : ' to your private space'} · Key sent directly to {currentProvider.name}.</div>
        </section>

        {showInspector && <aside className="ai-inspector">
          <div className="ai-inspector-head"><span>WORKING CONTEXT</span><button className="ai-icon-button" onClick={() => setShowInspector(false)} aria-label="Close panel"><X size={14} /></button></div>
          <section className="ai-inspector-section">
            <div className="ai-section-title"><span><FolderGit2 size={14} /> Repository</span><button onClick={onOpenRepositories}>Open workspace <ArrowDown size={12} /></button></div>
            <select className="ai-context-select" aria-label="Repository" value={selectedProjectId} onChange={event => setSelectedProjectId(event.target.value)}>
              <option value="">Choose a repository…</option>{projects.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
            {project && <select className="ai-context-select" aria-label="Working state" value={selectedStateId} onChange={event => setSelectedStateId(event.target.value)}>
              {project.states.filter(item => !item.archived).map(item => <option key={item.id} value={item.id}>{item.name} · {item.branch}</option>)}
            </select>}
            {projects.length === 0 && <div className="ai-empty-context"><FolderGit2 size={17} /><span>{projectError ? 'Connect or create a repository in the workspace.' : 'No repositories yet.'}</span><button onClick={onOpenRepositories}>Browse repositories</button></div>}
            {project && <>
              <div className="ai-files-heading"><span>Files in this state</span><small>{busyContext ? 'Loading…' : files.length}</small></div>
              <div className="ai-file-list">{files.slice(0, 80).map(file => <button key={file.path} className={selectedPath === file.path ? 'selected' : ''} onClick={() => setSelectedPath(file.path)}><FileCode2 size={13} /><span>{file.path}</span>{selectedPath === file.path && <Check size={12} />}</button>)}{files.length > 80 && <small className="ai-file-more">Showing first 80 files</small>}</div>
              {focusedFile && <label className="ai-include-toggle"><input type="checkbox" checked={includeFile} onChange={event => setIncludeFile(event.target.checked)} /><span>Include this file as AI context</span></label>}
            </>}
          </section>
          <section className="ai-inspector-section ai-pip-card">
            <div className="ai-section-title"><span><span className="ai-mini-pip"><Sparkles size={11} /></span> Pip, your project guide</span><span className="ai-online-dot">Ready</span></div>
            <p>Pip uses your selected model to review changes and prepare focused fixes. You approve every workspace edit.</p>
            <button onClick={() => askPip(true)}><ShieldCheck size={13} /> Review selected file</button>
            <button className="emphasis" onClick={() => askPip(false)} disabled={!focusedFile}><WandSparkles size={13} /> Fix with Pip</button>
          </section>
          <section className="ai-inspector-section">
            <div className="ai-section-title"><span><Users size={14} /> People</span><button onClick={onOpenTeams}>Invite</button></div>
            {currentTeam ? <div className="ai-people-card"><div className="ai-avatar-stack"><span>{initials(displayName(user, profile))}</span>{Array.from({ length: Math.min(Math.max(currentTeam.memberCount - 1, 0), 3) }, (_, index) => <i key={index}>{index + 2}</i>)}</div><div><b>{currentTeam.memberCount} {currentTeam.memberCount === 1 ? 'person' : 'people'}</b><small>Shared prompts are visible to this team</small></div></div> : <div className="ai-personal-note"><LockKeyhole size={13} />Private chat · switch spaces to share</div>}
            <button className="ai-wide-link" onClick={onOpenTeams}><Users size={13} /> Open teams and invitations <ArrowDown size={12} /></button>
          </section>
          <section className="ai-inspector-section ai-integrations">
            <div className="ai-section-title"><span><Activity size={14} /> Integrations</span><button onClick={onOpenRepositories}>Manage</button></div>
            <div className="ai-integration-row"><GitBranch size={14} /><span><b>GitHub</b><small>Repository review and publishing</small></span><span className="ai-connect-mark">↗</span></div>
            <div className="ai-integration-row"><span className="ai-supabase-mark">S</span><span><b>Supabase</b><small>Account and shared workspace</small></span><span className="ai-connect-mark">{supabase ? '●' : '○'}</span></div>
            <button className="ai-integration-link" onClick={onOpenRepositories}>Open integration settings <ArrowDown size={12} /></button>
          </section>
        </aside>}
      </div>

      {keyDialog && <AiSettingsDialog providerId={providerId} setProvider={providerChanged} keyVersion={keyVersion} setKeyVersion={setKeyVersion}
        tab={settingsTab} setTab={setSettingsTab} onClose={() => setKeyDialog(false)} skills={skills} setSkills={setSkills} teams={teams} onOpenRepositories={onOpenRepositories}
        onRefreshModels={() => void refreshModelCatalog()} modelsLoading={modelsLoading} modelsNotice={modelsNotice} userId={user.id} />}
    </main>
  </div>;
}

function MessageBubble({ message, own, currentUser, authorName }: { message: ChatMessage; own: boolean; currentUser: string; authorName?: string }) {
  if (message.role === 'status') return <div className="ai-generation-status"><span className="ai-status-orb"><LoaderCircle size={13} className="spin" /></span><span>{message.content}</span><small>{message.provider}</small></div>;
  const assistant = message.role === 'assistant';
  return <article className={'ai-message ' + (assistant ? 'assistant' : own ? 'own' : 'teammate')}>
    {assistant ? <span className="ai-message-avatar"><Sparkles size={13} /></span> : <span className="ai-message-avatar user">{own ? initials(currentUser) : initials(`T${message.user_id.slice(0, 3)}`)}</span>}
    <div className="ai-message-content"><div className="ai-message-meta"><b>{assistant ? 'Pip' : own ? currentUser : authorName ?? `Teammate #${message.user_id.slice(0, 8)}`}</b>{assistant && message.provider && <span>{message.provider}</span>}{Boolean(message.mentions?.length) && <span className="ai-mention-badge">@ mentioned</span>}<time>{ago(message.created_at)}</time></div><MessageContent text={message.content} /></div>
  </article>;
}

function MessageContent({ text }: { text: string }) {
  const blocks = text.split(/```([^\n]*)\n([\s\S]*?)```/g);
  const rendered = [];
  for (let index = 0; index < blocks.length; index += 3) {
    if (blocks[index]) rendered.push(<p key={`p${index}`}>{blocks[index]}</p>);
    if (blocks[index + 2] !== undefined) rendered.push(<div className="ai-code-block" key={`c${index}`}><div><code>{blocks[index + 1] || 'code'}</code><button onClick={() => void navigator.clipboard?.writeText(blocks[index + 2])} aria-label="Copy code"><Command size={12} /> Copy</button></div><pre>{blocks[index + 2]}</pre></div>);
  }
  return <div className="ai-message-text">{rendered}</div>;
}

function AiSettingsDialog({ providerId, setProvider, keyVersion, setKeyVersion, tab, setTab, onClose, skills, setSkills, teams, onOpenRepositories, onRefreshModels, modelsLoading, modelsNotice, userId }: {
  providerId: ProviderId; setProvider: (id: ProviderId) => void; keyVersion: number; setKeyVersion: (value: number | ((current: number) => number)) => void;
  tab: 'providers' | 'skills' | 'integrations'; setTab: (tab: 'providers' | 'skills' | 'integrations') => void; onClose: () => void;
  skills: Record<string, boolean>; setSkills: (value: Record<string, boolean>) => void; teams: TeamOption[]; onOpenRepositories: () => void;
  onRefreshModels: () => void; modelsLoading: boolean; modelsNotice: string; userId: string;
}) {
  const [keyInput, setKeyInput] = useState('');
  const [showKey, setShowKey] = useState(false);
  const selectedProvider = providers.find(provider => provider.id === providerId)!;
  const savedKey = useMemo(() => sessionStorage.getItem(keyName(providerId, userId)) ?? '', [providerId, userId, keyVersion]);
  function saveKey(event: FormEvent) {
    event.preventDefault();
    if (keyInput.trim()) sessionStorage.setItem(keyName(providerId, userId), keyInput.trim());
    setKeyInput(''); setKeyVersion(value => value + 1);
  }
  function removeKey() { sessionStorage.removeItem(keyName(providerId, userId)); setKeyInput(''); setKeyVersion(value => value + 1); }
  return <div className="ai-dialog-overlay" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="ai-settings-dialog" role="dialog" aria-modal="true" aria-labelledby="ai-settings-title">
      <header><div><span className="ai-kicker">PERSONAL AI SETUP</span><h2 id="ai-settings-title">Settings</h2></div><button className="ai-icon-button" onClick={onClose} aria-label="Close settings"><X size={16} /></button></header>
      <nav className="ai-settings-tabs"><button className={tab === 'providers' ? 'active' : ''} onClick={() => setTab('providers')}><Sparkles size={13} />Providers</button><button className={tab === 'skills' ? 'active' : ''} onClick={() => setTab('skills')}><WandSparkles size={13} />Skills</button><button className={tab === 'integrations' ? 'active' : ''} onClick={() => setTab('integrations')}><Activity size={13} />Integrations</button></nav>
      {tab === 'providers' && <div className="ai-settings-content">
        <p>Bring your own key. It is kept in this tab’s session storage and sent directly from your browser to the chosen AI provider. DualState does not save it to your account.</p>
        <label className="ai-settings-label">Provider<select value={providerId} onChange={event => { setProvider(event.target.value as ProviderId); setKeyInput(''); }}>
          {providers.map(provider => <option value={provider.id} key={provider.id}>{provider.name}</option>)}
        </select></label>
        <label className="ai-settings-label">API key <span className="ai-key-field"><input type={showKey ? 'text' : 'password'} autoComplete="off" value={keyInput} onChange={event => setKeyInput(event.target.value)} placeholder={savedKey ? 'Key saved in this tab' : selectedProvider.hint} /><button type="button" onClick={() => setShowKey(value => !value)}>{showKey ? 'Hide' : 'Show'}</button></span></label>
        <div className="ai-key-actions"><button className="ai-primary-button" onClick={saveKey} disabled={!keyInput.trim()}><Check size={14} /> Save for this tab</button><button onClick={removeKey} disabled={!savedKey}>Remove saved key</button><a href={selectedProvider.url} target="_blank" rel="noreferrer">Get a key ↗</a></div>
        {savedKey && <div className="ai-key-status"><span /> A key is available in this tab. The input stays hidden until you replace it.</div>}
        <div className="ai-model-discovery"><button onClick={onRefreshModels} disabled={modelsLoading}><RefreshCw size={12} className={modelsLoading ? 'spin' : ''} />{modelsLoading ? 'Loading your models…' : 'Load models available to me'}</button>{modelsNotice && <small>{modelsNotice}</small>}</div>
        <div className="ai-security-note"><LockKeyhole size={14} /><span><b>Keep your key safe</b><small>It is not shared with teammates or written to chat history. Clear it by removing the key or closing this browser tab.</small></span></div>
      </div>}
      {tab === 'skills' && <div className="ai-settings-content"><p>Choose the habits Pip follows when it reviews or explains work.</p>
        {[["codeReview", "Careful code review", "Call out correctness and maintainability risks."], ["explain", "Explain it simply", "Prefer useful plain language over jargon."], ["tests", "Think about tests", "Suggest checks and edge cases for proposed changes."], ["docs", "Remember documentation", "Mention docs that may need an update."]].map(([id, title, detail]) => <label className="ai-skill-row" key={id}><span><b>{title}</b><small>{detail}</small></span><input type="checkbox" checked={Boolean(skills[id])} onChange={event => setSkills({ ...skills, [id]: event.target.checked })} /></label>)}
        <div className="ai-security-note"><CircleHelp size={14} /><span><b>About reasoning effort</b><small>DualState detects native effort controls for supported models, including OpenRouter model metadata and xAI Grok 4.7. For other models, the selected effort is a prompt preference.</small></span></div>
      </div>}
      {tab === 'integrations' && <div className="ai-settings-content">
        <p>DualState uses your current sign-in for team spaces. Repository connections and review actions are managed in the workspace.</p>
        <div className="ai-integration-setting"><GitBranch size={16} /><span><b>GitHub repositories</b><small>Import, sync, review, and publish through the repository workspace.</small></span><button onClick={onOpenRepositories}>Open</button></div>
        <div className="ai-integration-setting"><span className="ai-supabase-mark">S</span><span><b>Supabase</b><small>Sign-in and team chat storage. {supabase ? 'Connected in this build.' : 'Add the app URL and key to enable.'}</small></span><span className="ai-integration-state">{supabase ? 'Connected' : 'Setup needed'}</span></div>
        <div className="ai-integration-setting"><span className="ai-vercel-mark">▲</span><span><b>Vercel</b><small>Deployment controls are not connected in this local build.</small></span><span className="ai-integration-state pending">Not connected</span></div>
        <div className="ai-security-note"><Users size={14} /><span><b>Team sharing</b><small>{teams.length ? `${teams.length} team${teams.length === 1 ? '' : 's'} available to share chats with.` : 'Create a team before starting a shared chat.'}</small></span></div>
      </div>}
      <footer><span><ShieldCheck size={13} /> API keys remain yours.</span><button onClick={onClose}>Done</button></footer>
    </section>
  </div>;
}
