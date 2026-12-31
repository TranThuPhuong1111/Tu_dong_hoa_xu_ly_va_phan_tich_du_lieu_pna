import { api } from './api';
import type { Job, JobFile, RuleId, Rules } from './api/types';

const POLL_MS = 1000;
const allRulesOn = (): Rules => ({
  vmap: true,
  missing: true,
  fill: true,
  nonpos: true,
  dedupe: true,
  outlier: true,
});

let files: JobFile[] = [];
let rules = allRulesOn();
let current: Promise<Job> | null = null;
let finished: Job | null = null;
let currentId: string | null = null;
/** Bumped whenever the job on screen stops being the right one, which also ends its polling. */
let generation = 0;
let onChange: () => void = () => {};

export const currentRules = (): Rules => rules;
/** The job for the files on screen, or null while there is none or it is still running. */
export const finishedJob = (): Job | null => finished;
export const isCurrentJob = (id: string): boolean => id === currentId;
export const onJobChange = (listener: () => void): void => {
  onChange = listener;
};

function invalidate(): void {
  generation++;
  current = null;
  finished = null;
  currentId = null;
}

/** The server job belongs to one exact set of files, branches and column mappings. */
export function setJobFiles(next: JobFile[]): void {
  if (JSON.stringify(next) === JSON.stringify(files)) return;
  files = structuredClone(next);
  invalidate();
}

export function resetJob(): void {
  files = [];
  rules = allRulesOn();
  invalidate();
}

async function waitUntilDone(id: string, mine: number): Promise<Job> {
  for (;;) {
    const job = await api.getJob(id);
    if (job.status === 'done') return job;
    if (job.status === 'error') {
      throw new Error(job.errorMessage ?? 'Không xử lý được dữ liệu. Vui lòng thử lại.');
    }
    if (mine !== generation) throw new Error('Lần xử lý này đã được thay thế.');
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  }
}

function track(work: Promise<Job>): Promise<Job> {
  const mine = generation;
  current = work;
  finished = null;
  onChange();
  work.then(
    (job) => {
      if (mine !== generation || current !== work) return;
      finished = job;
      onChange();
    },
    () => {
      // Lets the next visit to the screen try again.
      if (current === work) current = null;
    },
  );
  return work;
}

async function start(): Promise<Job> {
  const mine = generation;
  const { id } = await api.createJob({ files, rules });
  if (mine === generation) currentId = id;
  return waitUntilDone(id, mine);
}

/** Starts processing the files on screen, or returns the run already under way. */
export const ensureJob = (): Promise<Job> => current ?? track(start());

let ruleChanges = 0;
export function setRule(rule: RuleId, on: boolean): Promise<Job> {
  rules = { ...rules, [rule]: on };
  const change = ++ruleChanges;
  const previous = current;
  const rerun = async (): Promise<Job> => {
    const job = await previous?.catch(() => null);
    if (!job) return start();
    // Several quick clicks need one run with the final rules, not one run each.
    if (change !== ruleChanges) return job;
    const mine = generation;
    await api.updateJobRules(job.id, rules);
    return waitUntilDone(job.id, mine);
  };
  return track(rerun());
}
