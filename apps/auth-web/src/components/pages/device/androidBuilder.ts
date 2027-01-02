import {
  type AndroidBuildJob,
  type AndroidBuildStage,
  androidBuildActiveStatuses,
  androidBuildStageLabels,
  androidBuildStages,
} from '@photos/shared';

export type {
  AndroidBuilderPairing,
  AndroidBuilderStatus,
  AndroidBuildJob,
  AndroidIdentity,
  AndroidIdentityExport,
} from '@photos/shared';

export const buildStages = androidBuildStages;
export const stageLabels: Record<AndroidBuildStage, string> =
  androidBuildStageLabels;

/** True while the job is queued or in progress. */
export function activeJob(
  job?: AndroidBuildJob | null,
): job is AndroidBuildJob {
  return Boolean(
    job &&
      (androidBuildActiveStatuses as readonly string[]).includes(job.status),
  );
}

export type StageState = 'done' | 'current' | 'failed' | 'pending';

/** State of every stage, completed count and progress of the current one. */
export function jobStages(job: AndroidBuildJob) {
  const currentIndex = job.stage ? buildStages.indexOf(job.stage) : -1;
  const stages = buildStages.map((stage, index) => {
    const timing = job.stages[stage];
    let state: StageState = 'pending';
    if (job.status === 'published' || timing?.finishedAt) state = 'done';
    else if (index === currentIndex)
      state =
        job.status === 'failed'
          ? 'failed'
          : activeJob(job)
            ? 'current'
            : 'pending';
    else if (currentIndex > index) state = 'done';
    return { stage, label: stageLabels[stage], state };
  });
  const completed = stages.filter(({ state }) => state === 'done').length;
  const percent =
    job.percent === null
      ? null
      : Math.round(
          ((completed + Math.min(100, Math.max(0, job.percent)) / 100) /
            buildStages.length) *
            100,
        );
  return { stages, completed, percent };
}

/** «1 min 05 s» style duration. */
export function formatElapsed(milliseconds: number) {
  const seconds = Math.max(0, Math.floor(milliseconds / 1000));
  const minutes = Math.floor(seconds / 60);
  const rest = String(seconds % 60).padStart(2, '0');
  return minutes ? `${minutes} min ${rest} s` : `${seconds % 60} s`;
}
