'use client';
import { useParams } from 'next/navigation';
import CurrencyBreakdown from '../../../../../components/owner/CurrencyBreakdown';

/**
 * The currency analysis has its own tab: money reporting, not the daily
 * overview. Same section, same numbers - one line per currency, never a
 * combined figure.
 */
export default function CurrenciesPage() {
  const { id: restaurantId } = useParams<{ id: string }>();
  return (
    <main style={{ display: 'contents' }}>
      <CurrencyBreakdown restaurantId={restaurantId} />
    </main>
  );
}
