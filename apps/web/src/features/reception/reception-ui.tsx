import { PilotBadge } from '@/components/pilot/primitives';
import { CheckCircleIcon, ClockIcon, InfoIcon, AlertTriangleIcon } from '@/components/pilot/icons';

export function EstimateStateBadge({ state }: { state: 'DRAFT' | 'CANCELLED' }) {
  if (state === 'CANCELLED') {
    return (
      <PilotBadge tone="danger">
        <AlertTriangleIcon size={11} />
        CANCELLED
      </PilotBadge>
    );
  }
  return (
    <PilotBadge tone="stone">
      <ClockIcon size={11} />
      DRAFT
    </PilotBadge>
  );
}

export function ServiceKindBadge({ kind }: { kind: string }) {
  if (kind === 'PACKAGE') {
    return <PilotBadge tone="forest">PACKAGE</PilotBadge>;
  }
  if (kind === 'PROFILE') {
    return <PilotBadge tone="stone">PROFILE</PilotBadge>;
  }
  return <PilotBadge tone="neutral">TEST</PilotBadge>;
}

export function BookingModeIndicator({ booking, hasPatient }: { booking: boolean; hasPatient: boolean }) {
  if (booking) {
    return hasPatient ? (
      <PilotBadge tone="mint">
        <CheckCircleIcon size={11} />
        Patient linked
      </PilotBadge>
    ) : (
      <PilotBadge tone="warning">
        <AlertTriangleIcon size={11} />
        Patient required
      </PilotBadge>
    );
  }
  return (
    <PilotBadge tone="neutral">
      <InfoIcon size={11} />
      No patient required
    </PilotBadge>
  );
}
