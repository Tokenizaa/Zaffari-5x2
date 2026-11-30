"""
SmartShift Independent Mathematical Optimization Microservice (Python + Google OR-Tools CP-SAT)
Separates mathematical constraint programming from the frontend/BFF layer.
Run: uvicorn solver:app --host 0.0.0.0 --port 8001
"""
from typing import List, Optional, Dict, Any
from fastapi import FastAPI
from pydantic import BaseModel
from ortools.sat.python import cp_model

app = FastAPI(title="SmartShift CP-SAT Optimizer", version="1.0.0")


class StaffingSlot(BaseModel):
    day_index: int  # 0=Mon..6=Sun
    slot_start: str
    slot_end: str
    min_staff: int
    ideal_staff: int


class SectorInput(BaseModel):
    id: str
    name: str
    requirements: List[StaffingSlot]


class EmployeeInput(BaseModel):
    id: str
    full_name: str
    sector_id: str
    habitual_start: str
    habitual_end: str
    break_minutes: int
    weekly_hours_limit: float
    daily_hours_limit: float
    has_compensation_agreement: bool = False
    preferred_rest_days: List[int] = []


class OptimizerWeights(BaseModel):
    coverage: int = 100
    fairness: int = 60
    preserve_current: int = 40
    peak_reinforcement: int = 50


class OptimizerRequest(BaseModel):
    unit_id: str
    strategy: str
    dates: List[str]  # YYYY-MM-DD (7 or 14 or 28 days)
    sectors: List[SectorInput]
    employees: List[EmployeeInput]
    weights: OptimizerWeights = OptimizerWeights()


def time_to_min(hhmm: str) -> int:
    h, m = map(int, hhmm.split(":"))
    return h * 60 + m


@app.get("/health")
def health():
    return {"status": "ok", "engine": "ortools-cp-sat"}


@app.post("/solve")
def solve_schedule(req: OptimizerRequest) -> Dict[str, Any]:
    model = cp_model.CpModel()
    num_days = len(req.dates)
    num_emps = len(req.employees)

    if num_emps == 0:
        return {
            "status": "infeasible",
            "infeasibility_report": {
                "reasons": ["Nenhum funcionário ativo cadastrado para a unidade."],
                "additional_headcount_needed": 1,
            },
        }

    # Decision variable: work[e, d] in {0, 1}
    work = {}
    for e in range(num_emps):
        for d in range(num_days):
            work[e, d] = model.NewBoolVar(f"work_{e}_{d}")

    # Mandatory 5x2 weekly constraint: within every 7-day window, exactly 2 rest days (5 work days)
    for e in range(num_emps):
        for start in range(0, num_days, 7):
            end = min(start + 7, num_days)
            if end - start == 7:
                model.Add(sum(work[e, d] for d in range(start, end)) == 5)
        # Mandatory hard rule: rest days MUST NOT be consecutive (no 2 consecutive days off)
        for d in range(num_days - 1):
            model.Add(work[e, d] + work[e, d + 1] >= 1)
        # No more than 6 consecutive workdays
        for d in range(num_days - 6):
            model.Add(sum(work[e, k] for k in range(d, d + 7)) <= 6)

    # Sunday rotation rule (if >= 3 Sundays in horizon, at least 1 Sunday off)
    sunday_indices = [d for d in range(num_days) if d % 7 == 6]
    if len(sunday_indices) >= 3:
        for e in range(num_emps):
            for i in range(len(sunday_indices) - 2):
                model.Add(
                    sum(work[e, sunday_indices[i + k]] for k in range(3)) <= 2
                )

    # Objective: minimize coverage deficit & balance rest days
    penalties = []
    for sec in req.sectors:
        sec_emps = [idx for idx, emp in enumerate(req.employees) if emp.sector_id == sec.id]
        for slot in sec.requirements:
            for d in range(num_days):
                if d % 7 == slot.day_index:
                    s_min = time_to_min(slot.slot_start)
                    e_min = time_to_min(slot.slot_end)
                    eligible = []
                    for idx in sec_emps:
                        emp = req.employees[idx]
                        es = time_to_min(emp.habitual_start)
                        ee = time_to_min(emp.habitual_end)
                        if ee < es:
                            ee += 1440
                        if es <= s_min and ee >= e_min:
                            eligible.append(idx)
                    deficit = model.NewIntVar(0, 100, f"def_{sec.id}_{d}_{slot.slot_start}")
                    model.Add(sum(work[idx, d] for idx in eligible) + deficit >= slot.min_staff)
                    penalties.append(deficit * req.weights.coverage)

    # Preferred rest day bonus
    for e, emp in enumerate(req.employees):
        for d in range(num_days):
            if (d % 7) in emp.preferred_rest_days:
                penalties.append(work[e, d] * req.weights.fairness)

    model.Minimize(sum(penalties))

    solver = cp_model.CpSolver()
    solver.parameters.max_time_in_seconds = 10.0
    status = solver.Solve(model)

    if status not in (cp_model.OPTIMAL, cp_model.FEASIBLE):
        return {
            "status": "infeasible",
            "infeasibility_report": {
                "reasons": ["Restrições obrigatórias incompatíveis com o quadro atual."],
                "additional_headcount_needed": 1,
            },
        }

    assignments = []
    for e, emp in enumerate(req.employees):
        for d, date_str in enumerate(req.dates):
            is_working = solver.Value(work[e, d]) == 1
            assignments.append({
                "employee_id": emp.id,
                "sector_id": emp.sector_id,
                "work_date": date_str,
                "assignment_type": "work" if is_working else "rest",
                "shift_start": emp.habitual_start if is_working else None,
                "shift_end": emp.habitual_end if is_working else None,
            })

    return {
        "status": "completed",
        "solver": "ortools-cp-sat",
        "assignments": assignments,
    }
