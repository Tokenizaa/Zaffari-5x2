import type { Employee } from '../types/smartshift';

/** Restricts a real roster to the selected store before scheduling. */
export function filterEmployeesForUnit(employees: Employee[], unitId: string): Employee[] {
  return employees.filter((employee) => employee.unitId === unitId);
}
