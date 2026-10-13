'use client';

// crewQuestions — Bolt and Miso ask YOU things, with answer buttons in their
// speech bubble, and act on the answer. Every question comes from the
// selected project's real state (components, channels, incidents, analysis,
// budgets, tasks); "Not now" means it isn't asked again for this project.
//
//   Miso  monitoring gaps: no SSL / domain / uptime check, no alert channel,
//         no website analysis, no API budget, paused monitoring
//   Bolt  fixes: open incidents nobody sent to him, his plans waiting for
//         your approval
//
// One question at a time, never while they're mid-conversation.

import { useEffect, useRef } from 'react';
import { mio } from '@/lib/maintenance';
import { crewBusy, crewSay, onCrewAnswer } from './crewBus';

const ASK_EVERY = 45000; // ms between questions (when nothing else is going on)
const KEY = 'aakaario:crew-asked';

function asked() {
  try {
    return JSON.parse(localStorage.getItem(KEY) || '{}');
  } catch {
    return {};
  }
}
function remember(id) {
  try {
    const a = asked();
    a[id] = Date.now();
    localStorage.setItem(KEY, JSON.stringify(a));
  } catch {
    /* storage blocked — the question may come back next visit */
  }
}

/** The questions that apply right now, most useful first. */
function questionsFor(p, d) {
  const qs = [];
  const kinds = new Set((d.components || []).map((c) => c.kind));
  const https = (p.url || '').startsWith('https://');
  const openNotSent = (d.incidents || []).filter((i) => !(d.tasks || []).some((t) => t.incident_id === i.id && !['COMPLETE', 'BLOCKED', 'PARTIALLY_COMPLETE'].includes(t.status)));
  const waiting = (d.tasks || []).find((t) => t.status === 'APPROACH_PROPOSED');
  if (waiting) {
    qs.push({ id: `approach-${waiting.id}`, from: 'bolt', text: `I’ve got a plan for “${waiting.title.replace(/^Fix: /, '')}”. Want to look it over? I won’t touch anything until you approve.`, options: [['open-task', 'Show me the plan'], ['later', 'Later']], data: waiting.id });
  }
  if (openNotSent.length) {
    const i = openNotSent[0];
    qs.push({ id: `handoff-${i.id}`, from: 'bolt', text: `“${i.title}” is still open. Want Miso to send it to me? I’ll check her evidence and propose a fix first.`, options: [['handoff', 'Send it to Bolt'], ['no', 'Not now']], data: i.id });
  }
  if (!p.active && d.components?.length) {
    qs.push({ id: `resume-${p.id}`, from: 'miso', text: `Monitoring is paused for ${p.name}. Should I start watching it again?`, options: [['resume', 'Resume monitoring'], ['no', 'Keep paused']] });
  }
  if (!kinds.has('uptime') && p.url) {
    qs.push({ id: `uptime-${p.id}`, from: 'miso', text: `Nothing checks whether ${p.name} is up. Want me to add an uptime check?`, options: [['add:uptime', 'Add uptime check'], ['no', 'Not now']] });
  }
  if (https && !kinds.has('ssl')) {
    qs.push({ id: `ssl-${p.id}`, from: 'miso', text: 'Your site runs on HTTPS, but nobody watches the certificate. Want me to add an SSL check so it never expires by surprise?', options: [['add:ssl', 'Add SSL check'], ['no', 'Not now']] });
  }
  if (d.channels && !d.channels.length) {
    qs.push({ id: `alerts-${p.id}`, from: 'miso', text: 'Right now I can only tell you here. Want alerts by email, Slack or Teams too?', options: [['go:notifications', 'Set up alerts'], ['no', 'Not now']] });
  }
  if (p.url && d.analysis === null) {
    qs.push({ id: `analyse-${p.id}`, from: 'miso', text: `Should I analyse ${p.name} and suggest the monitoring that fits it?`, options: [['analyse', 'Yes, analyse it'], ['no', 'Not now']] });
  }
  if (p.url && !kinds.has('domain_expiry')) {
    qs.push({ id: `domain-${p.id}`, from: 'miso', text: 'Want me to watch the domain registration too? Losing a domain to a missed renewal is a bad day.', options: [['add:domain_expiry', 'Watch the domain'], ['no', 'Not now']] });
  }
  if (kinds.has('api_usage') && d.budget === false) {
    qs.push({ id: `budget-${p.id}`, from: 'miso', text: 'You track API usage but there’s no budget. Want to set one so I can warn you before the bill does?', options: [['go:usage', 'Set a budget'], ['no', 'Not now']] });
  }
  return qs;
}

export function useCrewQuestions({ projectId, project, current, crew, go, addKind, openTask, onError }) {
  const live = useRef({});
  useEffect(() => {
    live.current = { projectId, project, current, crew, go, addKind, openTask, onError };
  });
  const data = useRef({});
  const asking = useRef(null);
  const skipped = useRef(new Set()); // ignored / closed this session — don't nag

  // what we know about the selected project (refreshed every minute)
  useEffect(() => {
    if (!projectId) return undefined;
    let off = false;
    data.current = {};
    const load = async () => {
      const [comps, channels, analysis, incidents, usage] = await Promise.allSettled([
        mio.components(projectId), mio.channels(projectId), mio.analysis(projectId), mio.incidents(projectId, { status: 'open' }), mio.usage(projectId, '24h'),
      ]);
      if (off) return;
      data.current = {
        components: comps.status === 'fulfilled' ? comps.value.components : undefined,
        channels: channels.status === 'fulfilled' ? channels.value.channels : undefined,
        analysis: analysis.status === 'fulfilled' ? analysis.value.analysis : undefined,
        incidents: incidents.status === 'fulfilled' ? incidents.value.incidents : [],
        budget: usage.status === 'fulfilled' ? Boolean(usage.value.budgets?.daily_usd || usage.value.budgets?.monthly_usd) : undefined,
      };
    };
    const t = setTimeout(load, 2000);
    const iv = setInterval(load, 60000);
    return () => {
      off = true;
      clearTimeout(t);
      clearInterval(iv);
    };
  }, [projectId]);

  // ask one question at a time, when nobody is talking
  useEffect(() => {
    const iv = setInterval(() => {
      const { project: p, current: c, crew: tasks } = live.current;
      if (asking.current && Date.now() - asking.current.at > 65000) {
        skipped.current.add(asking.current.key); // unanswered (closed or ignored)
        asking.current = null;
      }
      if (!p || !c || document.hidden || crewBusy() || asking.current) return;
      const done = asked();
      const q = questionsFor({ ...p, active: c.active }, { ...data.current, tasks: tasks || [] }).find((x) => !done[`${p.id}:${x.id}`] && !skipped.current.has(`${p.id}:${x.id}`));
      if (!q) return;
      asking.current = { ...q, key: `${p.id}:${q.id}`, at: Date.now() };
      crewSay({ from: q.from, to: 'user', text: q.text, ask: { id: asking.current.key, options: q.options } });
    }, ASK_EVERY);
    return () => clearInterval(iv);
  }, []);

  // act on the answer
  useEffect(() => onCrewAnswer(async ({ id, value }) => {
    const q = asking.current;
    if (!q || q.key !== id) return;
    asking.current = null;
    remember(id);
    const { projectId: pid, go: goTo, addKind: add, openTask: open, onError: fail } = live.current;
    const reply = (text) => crewSay({ from: q.from, to: 'user', text });
    try {
      if (value === 'no' || value === 'later') reply(value === 'later' ? 'No rush — it’s in Bolt & Miso whenever you’re ready.' : 'Got it, I won’t ask again.');
      else if (value.startsWith('add:')) {
        add(value.slice(4));
        reply('Opening its settings — check them and press Add.');
      } else if (value.startsWith('go:')) {
        goTo(value.slice(3));
        reply('Here you go.');
      } else if (value === 'analyse') {
        goTo('overview');
        reply('Analysing your website now — the blueprint shows up on the Overview.');
        await mio.analyze(pid);
      } else if (value === 'resume') {
        await mio.setMonitoring(pid, true);
        reply('Monitoring is back on. I’ll run the checks right away.');
      } else if (value === 'handoff') {
        const t = await mio.handoff(pid, q.data);
        reply('On it! Miso’s findings are with me — I’ll propose an approach before I change anything.');
        open(t.id);
      } else if (value === 'open-task') {
        open(q.data);
      }
    } catch (e) {
      fail?.(e);
      reply(`That didn’t work: ${e.message}`);
    }
  }), []);
}
