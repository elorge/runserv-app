import { useEffect, useState } from 'react';
import api from '@/services/api';

type Plan = { id: string; destination: string; year: number; quarter: number; travellers: number; groupType: string; budget: number; currency: string; notes?: string | null; customer?: { firstName: string; lastName: string; phone: string } | null };

// What customers are planning (My Trip Planner). Staff also get contact details; partners do not.
export default function TripDemand({ url }: { url: string }) {
  const [plans, setPlans] = useState<Plan[] | null>(null);
  useEffect(() => { api.get(url).then((r) => setPlans(r.data.data.plans)).catch(() => setPlans(null)); }, [url]);
  if (!plans) return null;
  const staff = plans.some((p) => p.customer);
  return (
    <details className="my-2 bg-white border border-gray-200 rounded-xl p-4">
      <summary className="cursor-pointer font-semibold">Trip Planner: {plans.length} plans, {plans.reduce((n, p) => n + p.travellers, 0)} travellers</summary>
      <div className="overflow-x-auto mt-3">
        <table className="w-full text-sm">
          <thead><tr className="text-left text-gray-500"><th>Destination</th><th>When</th><th>Who</th><th>Customer’s budget</th>{staff && <th>Customer</th>}</tr></thead>
          <tbody>{plans.map((p) => (
            <tr key={p.id} className="border-t border-gray-100 align-top">
              <td className="py-2">{p.destination}{p.notes && <div className="text-gray-500">{p.notes}</div>}</td>
              <td>{p.quarter ? `Q${p.quarter} ` : ''}{p.year}</td>
              <td>{p.travellers} ({p.groupType.toLowerCase()})</td>
              <td>{p.currency} {p.budget.toLocaleString()}</td>
              {staff && <td>{p.customer ? `${p.customer.firstName} ${p.customer.lastName}, ${p.customer.phone}` : ''}</td>}
            </tr>
          ))}</tbody>
        </table>
      </div>
    </details>
  );
}
