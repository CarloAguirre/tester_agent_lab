export interface HealthResponse {
  status: 'ok';
}

export interface Task {
  id: string;
  title: string;
  completed: boolean;
}

export const TASK_TITLE_MAX_LENGTH = 120;

export interface CreateTaskDto {
  /** Non-empty after trimming, at most TASK_TITLE_MAX_LENGTH characters. */
  title: string;
}

export function isCreateTaskDto(value: unknown): value is CreateTaskDto {
  if (typeof value !== 'object' || value === null || !('title' in value)) {
    return false;
  }
  return typeof value.title === 'string' &&
    value.title.trim().length > 0 &&
    value.title.length <= TASK_TITLE_MAX_LENGTH;
}
