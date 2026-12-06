// admin-web/src/components/common/FleetBadge.tsx
// Shows staff that a driver / courier works for a fleet (earnings go to the fleet) and which one. Renders nothing for an independent driver.
import React from 'react';
import { Link } from 'react-router-dom';
import { Truck } from 'lucide-react';
import type { FleetAffiliation } from '@/types';

interface Props {
  fleet?: FleetAffiliation | null;
  /** Also show the assigned vehicle (detail pages). */
  withVehicle?: boolean;
}

const FleetBadge: React.FC<Props> = ({ fleet, withVehicle = false }) => {
  if (!fleet) return null;
  const v = fleet.vehicle;
  const title = `Works for ${fleet.fleetName} (${fleet.fleetStatus.toLowerCase()}). Earnings are paid to the fleet, not to the driver's wallet.`;
  return (
    <span className="inline-flex items-center gap-1.5 flex-wrap" title={title}>
      <Link
        to={`/fleets/${fleet.fleetPartnerId}`}
        onClick={(e) => e.stopPropagation()}
        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-indigo-100 text-indigo-700 hover:bg-indigo-200"
      >
        <Truck className="h-3 w-3" aria-hidden="true" />
        Fleet: {fleet.fleetName}
      </Link>
      {withVehicle && v && (
        <span className="text-xs text-gray-500">driving {v.make} {v.model} • {v.registrationNumber}</span>
      )}
    </span>
  );
};

export default FleetBadge;
