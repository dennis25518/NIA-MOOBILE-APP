import { getFriendlyErrorMessage } from '../core/networkManager';
import { reportError } from '../core/logger';

export interface UploadJob {
  id: string;
  type: 'story' | 'listing';
  title: string;
  stage: string;
  progress: number;
  thumbnailUri?: string | null;
  status: 'uploading' | 'done' | 'error';
  error?: string;
  retry?: () => void;
}

type UploadListener = (jobs: UploadJob[]) => void;

let jobs: UploadJob[] = [];
const listeners = new Set<UploadListener>();
const autoDismissTimers = new Map<string, ReturnType<typeof setTimeout>>();

function emit() {
  const snapshot = [...jobs];
  listeners.forEach((listener) => {
    try {
      listener(snapshot);
    } catch {}
  });
}

function updateJob(id: string, patch: Partial<UploadJob>) {
  jobs = jobs.map((job) => (job.id === id ? { ...job, ...patch } : job));
  emit();
}

export function getUploadJobs(): UploadJob[] {
  return [...jobs];
}

export function subscribeUploadJobs(listener: UploadListener): () => void {
  listeners.add(listener);
  listener([...jobs]);
  return () => {
    listeners.delete(listener);
  };
}

export function dismissUploadJob(id: string): void {
  const existingTimer = autoDismissTimers.get(id);
  if (existingTimer) {
    clearTimeout(existingTimer);
    autoDismissTimers.delete(id);
  }
  jobs = jobs.filter((job) => job.id !== id);
  emit();
}

export interface EnqueueUploadJobParams {
  type: 'story' | 'listing';
  title: string;
  initialStage: string;
  thumbnailUri?: string | null;
  doneStage?: string;
  runner: (ctx: {
    setStage: (stage: string) => void;
    setProgress: (pct: number) => void;
  }) => Promise<void>;
}

/**
 * Enqueues an upload job so Story and Listing publishing runs cleanly in the background
 * with live progress, done confirmation, and one-tap retry on failure.
 */
export function enqueueUploadJob(params: EnqueueUploadJobParams): string {
  const id = `upload_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

  const runJob = async () => {
    const existingTimer = autoDismissTimers.get(id);
    if (existingTimer) {
      clearTimeout(existingTimer);
      autoDismissTimers.delete(id);
    }

    updateJob(id, {
      status: 'uploading',
      stage: params.initialStage,
      progress: 5,
      error: undefined,
    });

    try {
      await params.runner({
        setStage: (stage: string) => updateJob(id, { stage }),
        setProgress: (pct: number) =>
          updateJob(id, { progress: Math.max(5, Math.min(99, Math.round(pct))) }),
      });

      updateJob(id, {
        status: 'done',
        progress: 100,
        stage: params.doneStage || 'Posted!',
        error: undefined,
      });

      const timer = setTimeout(() => {
        autoDismissTimers.delete(id);
        dismissUploadJob(id);
      }, 2800);
      autoDismissTimers.set(id, timer);
    } catch (err: any) {
      reportError(`uploadQueue.${params.type}`, err, { title: params.title });
      updateJob(id, {
        status: 'error',
        stage: 'Upload failed',
        error: getFriendlyErrorMessage(err, 'Please check your connection and try again.'),
        retry: () => {
          runJob();
        },
      });
    }
  };

  jobs = [
    {
      id,
      type: params.type,
      title: params.title,
      stage: params.initialStage,
      progress: 5,
      thumbnailUri: params.thumbnailUri || null,
      status: 'uploading',
    },
    ...jobs,
  ];
  emit();

  runJob();
  return id;
}
