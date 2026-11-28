import type { OptimizerInput, OptimizerOutput } from '../engine/optimizerEngine';
import type { ScheduleStrategy } from './smartshift';
import type { ImportedEmployeeRow } from '../lib/spreadsheet';

export type NavTab = 'generate' | 'config' | 'results' | 'history';

export type TransitionPhaseKey = 'base_44' | 'phase1_42' | 'phase2_40';

export interface LaborConfigState {
  transitionPhase: TransitionPhaseKey;
  sundayRule: '1_in_3' | 'alternate' | 'none';
  preferConsecutiveRest: boolean;
  strategy: ScheduleStrategy;
  maxDailyHours: number;
  minInterShiftHours: number;
}

export interface ScheduleRunRecord {
  id: string;
  createdAt: string;
  unitId: string;
  unitName: string;
  importedFileName: string;
  startDate: string;
  endDate: string;
  employeeCount: number;
  status: 'completed' | 'infeasible' | 'has_violations';
  input: OptimizerInput;
  result: OptimizerOutput;
  importedEmployees: ImportedEmployeeRow[];
}
