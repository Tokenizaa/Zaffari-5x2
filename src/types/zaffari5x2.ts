import type { OptimizerInput, OptimizerOutput } from '../engine/optimizerEngine';
import type {
  GenerationStatus,
  LaborRuleVersion,
  ScheduleStrategy,
} from './smartshift';
import type { ImportedEmployeeRow } from '../lib/spreadsheet';

export type NavTab = 'generate' | 'employees' | 'config' | 'results' | 'help';

export type ThemeMode = 'light' | 'dark';

export type TransitionPhaseKey =
  | 'auto_normative'
  | 'base_44'
  | 'phase1_42'
  | 'phase2_40'
  | 'custom';

export interface LaborConfigState {
  transitionPhase: TransitionPhaseKey;
  sundayRule: '1_in_3' | 'alternate' | 'none';
  enforceNonConsecutiveRest: true;
  requireMandatoryCoverage: boolean;
  strategy: ScheduleStrategy;
  maxDailyHours: number;
  maxWeeklyHours: number;
  minInterShiftHours: number;
  minBreakMinutesForOver6h: number;
  maxConsecutiveWorkDays: number;
  weeklyRestDaysRequired: number;
  customRuleValidationStatus: LaborRuleVersion['validationStatus'];
}

export interface ScheduleRunRecord {
  id: string;
  createdAt: string;
  unitId: string;
  unitName: string;
  dataMode: 'real' | 'demo';
  sourceLabel: string; // e.g. filename, 'Cadastro manual', or 'Demonstração fictícia'
  startDate: string;
  endDate: string;
  employeeCount: number;
  generationStatus: GenerationStatus;
  input: OptimizerInput;
  result: OptimizerOutput;
  importedEmployees?: ImportedEmployeeRow[];
}
