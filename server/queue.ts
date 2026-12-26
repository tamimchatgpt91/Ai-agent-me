import crypto from 'crypto';
import { QUEUE_CONCURRENCY } from './config.ts';

export interface QueueJobState {
  id: string;
  ownerId: string;
  batchId: string;
  fileName: string;
  operation: string;
  status: 'queued' | 'processing' | 'completed' | 'failed';
  progress: number;
  attempts: number;
  outputFileId?: string;
  errorMessage?: string;
  summary?: string;
  createdAt: string;
  updatedAt: string;
}

type RunnerTask = {
  job: QueueJobState;
  execute: () => Promise<{ outputFileId?: string; summary?: string }>;
};

const jobsById = new Map<string, QueueJobState>();
const pendingQueue: RunnerTask[] = [];
let activeWorkers = 0;

function pumpQueue(): void {
  while (activeWorkers < QUEUE_CONCURRENCY && pendingQueue.length > 0) {
    const task = pendingQueue.shift();
    if (!task) break;
    activeWorkers += 1;
    void runTask(task);
  }
}

async function runTask(task: RunnerTask): Promise<void> {
  const { job } = task;
  job.status = 'processing';
  job.progress = 20;
  job.attempts += 1;
  job.updatedAt = new Date().toISOString();

  try {
    const result = await task.execute();
    job.progress = 100;
    job.status = 'completed';
    job.outputFileId = result.outputFileId;
    job.summary = result.summary;
    job.updatedAt = new Date().toISOString();
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Processing failed';
    if (job.attempts < 2) {
      job.status = 'queued';
      job.progress = 0;
      job.errorMessage = `Retrying after transient error: ${msg.slice(0, 140)}`;
      job.updatedAt = new Date().toISOString();
      pendingQueue.push(task);
    } else {
      job.status = 'failed';
      job.errorMessage = msg.slice(0, 300);
      job.updatedAt = new Date().toISOString();
    }
  } finally {
    activeWorkers -= 1;
    pumpQueue();
  }
}

export function enqueueJob(params: {
  ownerId: string;
  batchId: string;
  fileName: string;
  operation: string;
  execute: () => Promise<{ outputFileId?: string; summary?: string }>;
}): QueueJobState {
  const id = `job_${crypto.randomBytes(8).toString('hex')}`;
  const now = new Date().toISOString();
  const job: QueueJobState = {
    id,
    ownerId: params.ownerId,
    batchId: params.batchId,
    fileName: params.fileName,
    operation: params.operation,
    status: 'queued',
    progress: 0,
    attempts: 0,
    createdAt: now,
    updatedAt: now,
  };
  jobsById.set(id, job);
  pendingQueue.push({ job, execute: params.execute });
  pumpQueue();
  return { ...job };
}

export function listBatchJobs(ownerId: string, batchId?: string): QueueJobState[] {
  return Array.from(jobsById.values())
    .filter((j) => j.ownerId === ownerId && (!batchId || j.batchId === batchId))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 120)
    .map((j) => ({ ...j }));
}
