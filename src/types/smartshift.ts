export type UserRole =
  | 'admin_geral'
  | 'gestor_rh'
  | 'gerente_regional'
  | 'gerente_unidade'
  | 'supervisor_setor'
  | 'visualizador';

export type CommercialFormat = 'Supermercado' | 'Hipermercado' | 'Atacadista';

export type DayType =
  | 'monday'
  | 'tuesday'
  | 'wednesday'
  | 'thursday'
  | 'friday'
  | 'saturday'
  | 'sunday'
  | 'holiday';

export type VerificationStatus =
  | 'public_initial_pending_operational_confirmation'
  | 'verified_operational'
  | 'divergent'
  | 'pending_review';

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  role: UserRole;
  organizationId: string;
  allowedUnitIds: string[];
  allowedSectorIds: string[];
}

export interface Organization {
  id: string;
  name: string;
  cnpj: string;
  slug: string;
  isDemo: boolean;
  timezone: string;
  currency: string;
  unitCount?: number;
  employeeCount?: number;
  createdAt: string;
}

export interface UnitOperatingHour {
  id?: string;
  unitId: string;
  dayType: DayType;
  isClosed: boolean;
  openTime: string | null;
  closeTime: string | null;
  closesNextDay: boolean;
  notes?: string | null;
  updatedAt?: string;
}

export interface UnitSpecialDate {
  id: string;
  unitId: string;
  specialDate: string;
  description: string;
  dateCategory:
    | 'national_holiday'
    | 'state_holiday'
    | 'municipal_holiday'
    | 'special_date'
    | 'exceptional_override';
  isClosed: boolean;
  openTime: string | null;
  closeTime: string | null;
  closesNextDay: boolean;
}

export interface Unit {
  id: string;
  organizationId: string;
  internalCode: string;
  name: string;
  commercialFormat: CommercialFormat;
  brandGroup: 'Zaffari/Bourbon' | 'Cestto' | 'Rede Demo' | string;
  address: string;
  city: string;
  state: string;
  regionGroup: string;
  cnpj?: string | null;
  managerName?: string | null;
  isDemo: boolean;
  sourceName: string;
  sourceUrl?: string | null;
  consultedAt?: string | null;
  verificationStatus: VerificationStatus;
  userModified: boolean;
  active: boolean;
  updatedAt: string;
  operatingHours?: UnitOperatingHour[];
  specialDates?: UnitSpecialDate[];
  sectorCount?: number;
  employeeCount?: number;
}

export interface StaffingRequirement {
  id?: string;
  sectorId?: string;
  dayType: 'weekday' | 'saturday' | 'sunday' | 'holiday' | DayType;
  slotStart: string;
  slotEnd: string;
  minStaff: number;
  idealStaff: number;
}

export interface Sector {
  id: string;
  unitId: string;
  code: string;
  name: string;
  supervisorName?: string | null;
  openTime: string;
  closeTime: string;
  active: boolean;
  requirements: StaffingRequirement[];
  employeeCount?: number;
}

export interface Employee {
  id: string;
  organizationId: string;
  unitId: string;
  unitName?: string;
  sectorId: string;
  sectorName?: string;
  registrationCode: string;
  fullName: string;
  roleTitle: string;
  jobFunction: string;
  contractType: string;
  weeklyHoursLimit: number;
  dailyHoursLimit: number;
  hasCompensationAgreement: boolean;
  habitualStart: string;
  habitualEnd: string;
  breakMinutes: number;
  currentRegime: string;
  currentRestDays: string[];
  preferredRestDays: number[]; // 0=Seg..6=Dom
  workingDays?: number[]; // 0=Seg..6=Dom atualmente trabalhados
  unavailableDates?: string[]; // YYYY-MM-DD indisponibilidade justificada
  shiftRestriction?: 'none' | 'morning_only' | 'afternoon_only' | 'no_sundays' | 'custom_max_end';
  maxEndTime?: string | null;
  notes?: string;
  restrictions: string[];
  skills: string[];
  admissionDate?: string | null;
  isDemo: boolean;
  active: boolean;
}

export interface LaborRuleVersion {
  id: string;
  organizationId: string;
  ruleCode: string;
  title: string;
  description?: string;
  normativeSource: string;
  articleRef: string;
  effectiveFrom: string;
  effectiveTo?: string | null;
  applicability: string;
  maxDailyMinutes: number;
  maxWeeklyMinutes: number;
  minInterShiftRestMinutes: number;
  minBreakMinutesForOver6h?: number;
  maxConsecutiveWorkDays?: number;
  weeklyRestDaysRequired: number;
  sundayRule: '1_in_3' | 'alternate' | 'none';
  requiresCompensationInstrumentOver8h: boolean;
  validationStatus: 'homologated' | 'pending_legal_validation' | 'archived';
  validatedBy?: string | null;
  validatedAt?: string | null;
}

export interface CollectiveAgreement {
  id: string;
  organizationId: string;
  title: string;
  unionName: string;
  city?: string | null;
  state?: string | null;
  allowsDailyCompensation: boolean;
  maxDailyMinutes: number;
  sundayRule: '1_in_3' | 'alternate';
  effectiveFrom: string;
  effectiveTo?: string | null;
  validationStatus: 'homologated' | 'pending_legal_validation';
}

export type ScheduleStrategy =
  | 'coverage_first'
  | 'fairness_first'
  | 'preserve_current'
  | 'peak_reinforcement';

export interface ScheduleAssignment {
  id: string;
  scenarioId: string;
  employeeId: string;
  employeeName?: string;
  registrationCode?: string;
  sectorId: string;
  sectorName?: string;
  workDate: string; // YYYY-MM-DD
  assignmentType: 'work' | 'rest' | 'vacation' | 'absence' | 'holiday_off';
  shiftStart: string | null;
  shiftEnd: string | null;
  breakStart: string | null;
  breakEnd: string | null;
  breakMinutes: number;
  workedMinutes: number;
  isManualOverride: boolean;
}

export interface ScheduleValidation {
  id?: string;
  scenarioId?: string;
  employeeId?: string | null;
  employeeName?: string | null;
  sectorName?: string | null;
  workDate?: string | null;
  severity: 'mandatory_violation' | 'warning' | 'pending_legal_validation';
  ruleCategory?: 'legal' | 'mandatory_operational' | 'coverage_operational';
  ruleCode: string;
  message: string;
  suggestedFix?: string;
  resolved: boolean;
}

export interface CoverageSlotMetric {
  sectorId: string;
  sectorName: string;
  workDate: string;
  dayLabel: string;
  slotStart: string;
  slotEnd: string;
  scheduledActive: number;
  onBreak: number;
  minRequired: number;
  idealRequired: number;
  deficit: number;
  surplus: number;
  hasConfiguredRequirements?: boolean;
  isClosedDay?: boolean;
  status?: 'Atendido' | 'Déficit' | 'Não configurado' | 'Fechada';
}

export type GenerationStatus =
  | 'valid'
  | 'incomplete'
  | 'invalid'
  | 'valid_with_caveats'
  | 'infeasible'
  | 'insufficient_data'
  | 'error';

export interface ExplainabilityReport {
  allocatedEmployees: number;
  totalWorkDays: number;
  totalRestDays: number;
  respectedJourneysSummary: string;
  hardConstraintsChecked: string[];
  softCriteriaApplied: string[];
  problemsFound: string[];
  coverageGaps: Array<{
    sectorName: string;
    workDate: string;
    slot: string;
    required: number;
    allocated: number;
    deficit: number;
  }>;
  unconfiguredSectors?: string[];
  selectionCriteria: string;
  isPendingLegalValidation: boolean;
  nonConsecutiveRestEnforced?: boolean;
  normativeTransitions?: string[];
}

export interface ScenarioMetrics {
  totalPlannedHours: number;
  totalOvertimeHours: number;
  averageCoveragePct: number;
  totalDeficitSlots: number;
  totalSurplusSlots: number;
  sundayFairnessScore: number;
  restBalanceScore: number;
  shiftChangesCount: number;
  mandatoryViolationsCount: number;
  warningsCount: number;
  pendingLegalCount: number;
  restDaysDistributedCount?: number;
  sundaysWorkedCount?: number;
  unmetPreferencesCount?: number;
}

export interface InfeasibilityReport {
  feasible: boolean;
  reasons: string[];
  deficitSectors: Array<{
    sectorId: string;
    sectorName: string;
    uncoveredSlots: number;
    peakDeficit: number;
    additionalHeadcountNeeded: number;
  }>;
  conflictingConstraints: string[];
}

export interface ScheduleScenario {
  id: string;
  periodId: string;
  unitId: string;
  unitName?: string;
  name: string;
  strategy: ScheduleStrategy;
  weights: {
    coverage: number;
    fairness: number;
    preserveCurrent: number;
    peakReinforcement: number;
  };
  engineStatus: 'pending' | 'processing' | 'completed' | 'failed' | 'infeasible';
  engineUsed: string;
  summaryMetrics: ScenarioMetrics;
  infeasibilityReport?: InfeasibilityReport | null;
  isSelected: boolean;
  createdAt: string;
  assignments?: ScheduleAssignment[];
  validations?: ScheduleValidation[];
  coverage?: CoverageSlotMetric[];
}

export interface SchedulePeriod {
  id: string;
  organizationId: string;
  unitId: string;
  unitName?: string;
  name: string;
  startDate: string;
  endDate: string;
  status: 'draft' | 'simulating' | 'validated' | 'approved' | 'published' | 'archived';
  createdBy: string;
  createdAt: string;
  scenarios?: ScheduleScenario[];
}

export interface ScheduleApproval {
  id: string;
  periodId: string;
  scenarioId: string;
  action: 'submitted' | 'validated' | 'approved' | 'rejected' | 'published';
  actorEmail: string;
  actorRole: string;
  comments: string | null;
  createdAt: string;
}

export interface SchedulePublication {
  id: string;
  periodId: string;
  scenarioId: string;
  versionNumber: number;
  validFrom: string;
  validTo: string;
  publishedBy: string;
  publishedAt: string;
}

export interface AuditLog {
  id: string;
  organizationId: string | null;
  actorEmail: string;
  actorRole: string;
  entityType: string;
  entityId: string;
  action: string;
  previousValue: unknown;
  newValue: unknown;
  createdAt: string;
}

export interface NetworkMonitoringStats {
  totalUnits: number;
  zaffariBourbonCount: number;
  cesttoCount: number;
  demoCount: number;
  verifiedOperationalCount: number;
  pendingConfirmationCount: number;
  userModifiedCount: number;
  sourceUrl: string;
  consultedAt: string;
}
