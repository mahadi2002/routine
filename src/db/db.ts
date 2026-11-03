import Dexie, { type DexieOptions, type EntityTable } from 'dexie';
import type { ExportFilter } from '../engine/agenda';
import type {
  Assessment,
  CalendarVersion,
  Category,
  ClassLog,
  Course,
  CustomEvent,
  Institution,
  Task,
  TaskLog,
  Trimester,
} from '../engine/types';

export interface Setting {
  key: string;
  value: unknown;
  updatedAt?: string;
}

export interface ExportPreset {
  id: string;
  name: string;
  filter: ExportFilter;
  createdAt: string;
  updatedAt?: string;
}

/** Local, offline-first store. No DOM or React imports: a mobile app can reuse this. */
export class RoutineDB extends Dexie {
  institutions!: EntityTable<Institution, 'id'>;
  trimesters!: EntityTable<Trimester, 'id'>;
  calendarVersions!: EntityTable<CalendarVersion, 'id'>;
  courses!: EntityTable<Course, 'id'>;
  assessments!: EntityTable<Assessment, 'id'>;
  events!: EntityTable<CustomEvent, 'id'>;
  tasks!: EntityTable<Task, 'id'>;
  categories!: EntityTable<Category, 'id'>;
  classLogs!: EntityTable<ClassLog, 'key'>;
  taskLogs!: EntityTable<TaskLog, 'key'>;
  settings!: EntityTable<Setting, 'key'>;
  presets!: EntityTable<ExportPreset, 'id'>;
  syncShadow!: EntityTable<SyncShadow, 'key'>;
  syncMeta!: EntityTable<SyncMeta, 'key'>;

  /** `options` can give another storage backend (the in-memory one that holds an unlocked vault). */
  constructor(name = 'routine', options?: DexieOptions) {
    super(name, options);
    this.version(1).stores({
      institutions: 'id',
      trimesters: 'id, institutionId',
      calendarVersions: 'id, trimesterId, [trimesterId+version]',
      courses: 'id, trimesterId, code',
      assessments: 'id, courseId, date',
      events: 'id, date, courseId, categoryId',
      tasks: 'id, due, done, categoryId',
      categories: 'id',
      classLogs: 'key, courseId, date',
      settings: 'key',
      presets: 'id',
    });
    this.version(2).stores({ syncShadow: 'key', syncMeta: 'key' });
    this.version(3).stores({ taskLogs: 'key, taskId, date' });
  }
}

/** Last synced version of a record (see src/sync). Local-only. */
export interface SyncShadow {
  /** `${table}:${id}` */
  key: string;
  hash: string;
  deleted: boolean;
}

export interface SyncMeta {
  /** `state`: the signed-in account's sync position. `owner`: whose data stays on this device after signing out. */
  key: 'state' | 'owner';
  userId: string;
  /** Highest server rev applied on this device. */
  cursor: number;
  lastSyncedAt?: string;
}

export const USER_TABLES = ['courses', 'assessments', 'events', 'tasks', 'categories', 'classLogs', 'taskLogs', 'settings', 'presets'] as const;
export type UserTable = (typeof USER_TABLES)[number];
