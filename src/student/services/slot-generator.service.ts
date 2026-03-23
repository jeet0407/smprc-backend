import { Injectable } from '@nestjs/common';
import { DocumentType, UserRole } from '@prisma/client';

export interface SlotDefinition {
  slotKey: string;
  assignedStep: number;
  assignedRole: UserRole;
}

export interface WorkflowStepDefinition {
  stepOrder: number;
  assignedRole: UserRole;
}

@Injectable()
export class SlotGeneratorService {
  /**
   * Generate document slots for signature placement
   * NO COORDINATES - only slotKey, assignedStep, and role mapping
   * Coordinates come from PDF anchor markers
   *
   * @param facultyCount - Number of faculty approvers
   * @param needsDirector - Whether director signature is needed (physical only)
   * @returns Array of slot definitions
   */
  generateSlots(
    facultyCount: number,
    needsDirector: boolean,
    documentType: DocumentType = DocumentType.PROPOSAL,
  ): SlotDefinition[] {
    const slots: SlotDefinition[] = [];

    if (documentType !== DocumentType.FINANCIAL) {
      // Student signature (auto-signed on submission)
      slots.push({
        slotKey: 'student_signature',
        assignedStep: 0, // Step 0 = student (before workflow starts)
        assignedRole: UserRole.STUDENT_HEAD,
      });
    }

    // Faculty signatures (dynamic count)
    // Step 1 onwards for faculty based on count
    for (let i = 0; i < facultyCount; i++) {
      slots.push({
        slotKey: `faculty_${i + 1}_signature`,
        assignedStep: i + 1, // Faculty steps start from 1
        assignedRole: UserRole.FACULTY,
      });
    }

    // Office workflow signatures
    // These start after all faculty approvals
    const officeStartStep = facultyCount + 1;

    if (documentType === DocumentType.FINANCIAL) {
      slots.push(
        {
          slotKey: 'chairman_signature',
          assignedStep: officeStartStep,
          assignedRole: UserRole.CHAIRMAN_F_SW,
        },
        {
          slotKey: 'associate_dean_signature',
          assignedStep: officeStartStep + 1,
          assignedRole: UserRole.ASSOCIATE_DEAN_SW,
        },
        {
          slotKey: 'dean_signature',
          assignedStep: officeStartStep + 2,
          assignedRole: UserRole.DEAN_SW,
        },
      );
    } else {
      slots.push(
        {
          slotKey: 'office_clerk_signature',
          assignedStep: officeStartStep,
          assignedRole: UserRole.OFFICE_CLERK,
        },
        {
          slotKey: 'chairman_signature',
          assignedStep: officeStartStep + 1,
          assignedRole: UserRole.CHAIRMAN_F_SW,
        },
        {
          slotKey: 'associate_dean_signature',
          assignedStep: officeStartStep + 2,
          assignedRole: UserRole.ASSOCIATE_DEAN_SW,
        },
        {
          slotKey: 'dean_signature',
          assignedStep: officeStartStep + 3,
          assignedRole: UserRole.DEAN_SW,
        },
      );
    }

    // Director signature (physical only - no digital signature slot)
    // This is just for documentation/template purposes
    if (needsDirector) {
      // No slot creation needed - director signature is physical
      // The PDF template will have a placeholder but no digital signature
    }

    return slots;
  }

  /**
   * Generate workflow steps based on faculty selection
   *
   * @param selectedFacultyIds - Array of faculty user IDs selected for approval
   * @returns Array of workflow step definitions
   */
  generateWorkflowSteps(
    selectedFacultyIds: string[],
    documentType: DocumentType = DocumentType.PROPOSAL,
  ): WorkflowStepDefinition[] {
    const steps: WorkflowStepDefinition[] = [];

    // Faculty steps (dynamic based on selection)
    selectedFacultyIds.forEach((_, index) => {
      steps.push({
        stepOrder: index + 1,
        assignedRole: UserRole.FACULTY,
      });
    });

    // Office workflow steps (fixed)
    const officeStartStep = selectedFacultyIds.length + 1;

    if (documentType === DocumentType.FINANCIAL) {
      steps.push(
        {
          stepOrder: officeStartStep,
          assignedRole: UserRole.CHAIRMAN_F_SW,
        },
        {
          stepOrder: officeStartStep + 1,
          assignedRole: UserRole.ASSOCIATE_DEAN_SW,
        },
        {
          stepOrder: officeStartStep + 2,
          assignedRole: UserRole.DEAN_SW,
        },
      );
    } else {
      steps.push(
        {
          stepOrder: officeStartStep,
          assignedRole: UserRole.OFFICE_CLERK,
        },
        {
          stepOrder: officeStartStep + 1,
          assignedRole: UserRole.CHAIRMAN_F_SW,
        },
        {
          stepOrder: officeStartStep + 2,
          assignedRole: UserRole.ASSOCIATE_DEAN_SW,
        },
        {
          stepOrder: officeStartStep + 3,
          assignedRole: UserRole.DEAN_SW,
        },
      );
    }

    return steps;
  }

  /**
   * Get slot key for a specific workflow step
   *
   * @param stepOrder - The step number in the workflow
   * @param role - The role assigned to this step
   * @param facultyCount - Total number of faculty in workflow
   * @returns The corresponding slot key
   */
  getSlotKeyForStep(
    stepOrder: number,
    role: UserRole,
    facultyCount: number,
    documentType: DocumentType = DocumentType.PROPOSAL,
  ): string {
    if (role === UserRole.STUDENT_HEAD) {
      return 'student_signature';
    }

    if (role === UserRole.FACULTY) {
      // Faculty steps are 1 through facultyCount
      return `faculty_${stepOrder}_signature`;
    }

    // Office roles
    const officeStartStep = facultyCount + 1;
    const officeStepOffset = stepOrder - officeStartStep;

    if (documentType === DocumentType.FINANCIAL) {
      switch (officeStepOffset) {
        case 0:
          return 'chairman_signature';
        case 1:
          return 'associate_dean_signature';
        case 2:
          return 'dean_signature';
        default:
          throw new Error(`Invalid step order ${stepOrder} for role ${role}`);
      }
    }

    switch (officeStepOffset) {
      case 0:
        return 'office_clerk_signature';
      case 1:
        return 'chairman_signature';
      case 2:
        return 'associate_dean_signature';
      case 3:
        return 'dean_signature';
      default:
        throw new Error(`Invalid step order ${stepOrder} for role ${role}`);
    }
  }

  /**
   * Validate if slot configuration matches faculty count
   */
  validateSlotConfiguration(
    slots: SlotDefinition[],
    facultyCount: number,
  ): boolean {
    const facultySlots = slots.filter((slot) =>
      slot.slotKey.startsWith('faculty_'),
    );
    return facultySlots.length === facultyCount;
  }

  /**
   * Get total workflow steps count (excluding student step 0)
   */
  getTotalSteps(
    facultyCount: number,
    documentType: DocumentType = DocumentType.PROPOSAL,
  ): number {
    return documentType === DocumentType.FINANCIAL
      ? facultyCount + 3
      : facultyCount + 4;
  }

  /**
   * Check if a step is a faculty step
   */
  isFacultyStep(stepOrder: number, facultyCount: number): boolean {
    return stepOrder >= 1 && stepOrder <= facultyCount;
  }

  /**
   * Check if a step is an office step
   */
  isOfficeStep(
    stepOrder: number,
    facultyCount: number,
    documentType: DocumentType = DocumentType.PROPOSAL,
  ): boolean {
    const officeStartStep = facultyCount + 1;
    const totalSteps = this.getTotalSteps(facultyCount, documentType);
    return stepOrder >= officeStartStep && stepOrder <= totalSteps;
  }

  /**
   * Get human-readable step name
   */
  getStepName(
    stepOrder: number,
    facultyCount: number,
    documentType: DocumentType = DocumentType.PROPOSAL,
  ): string {
    if (stepOrder === 0) {
      return 'Student Head';
    }

    if (this.isFacultyStep(stepOrder, facultyCount)) {
      return `Faculty ${stepOrder}`;
    }

    const officeStartStep = facultyCount + 1;
    const officeStepOffset = stepOrder - officeStartStep;

    if (documentType === DocumentType.FINANCIAL) {
      switch (officeStepOffset) {
        case 0:
          return 'Chairman F&SW';
        case 1:
          return 'Associate Dean SW';
        case 2:
          return 'Dean SW';
        default:
          return 'Unknown';
      }
    }

    switch (officeStepOffset) {
      case 0:
        return 'Office Clerk';
      case 1:
        return 'Chairman F&SW';
      case 2:
        return 'Associate Dean SW';
      case 3:
        return 'Dean SW';
      default:
        return 'Unknown';
    }
  }
}
